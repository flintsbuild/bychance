-- Optional for hosts using the Postgres waiting queue without a directory.
-- People who select a strict preference see only explicitly compatible profiles.
create or replace function by_chance.profile(input jsonb)
returns jsonb language plpgsql immutable set search_path = '' as $$
declare
  person_name text := trim(input->>'name');
  person_age integer;
  interests jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(input) is distinct from 'object' or octet_length((input - 'photo')::text) > 5000
    or person_name is null or length(person_name) not between 1 and 80 then
    raise exception 'Enter a name between 1 and 80 characters';
  end if;
  if length(coalesce(input->>'photo','')) > 262144 then
    raise exception 'Choose a smaller photo';
  end if;
  if coalesce(input->>'age','') !~ '^[0-9]{1,3}$' then
    raise exception 'Enter your age';
  end if;
  person_age := (input->>'age')::integer;
  if person_age not between 18 and 120 then raise exception 'This room is for adults 18 and over'; end if;
  if coalesce(upper(input->>'type'),'') !~ '^[EI][SN][TF][JP]$' then
    raise exception 'Complete the personality quiz first';
  end if;
  if jsonb_typeof(input->'interests') = 'array' then
    select coalesce(jsonb_agg(label order by position), '[]'::jsonb) into interests
      from (
        select left(trim(value #>> '{}'),32) as label, position
        from jsonb_array_elements(input->'interests') with ordinality as item(value,position)
        where jsonb_typeof(value)='string' and trim(value #>> '{}')<>''
        order by position limit 5
      ) chosen;
  end if;
  return jsonb_build_object(
    'gender',case when input->>'gender' in ('woman','man','nonbinary') then input->>'gender' end,
    'showMe',case when input->>'showMe' in ('men','women','everyone') then input->>'showMe' end,
    'interests',interests,
    'prompt',left(trim(coalesce(input->>'prompt','')),100),
    'answer',left(trim(coalesce(input->>'answer','')),160),
    'name',person_name, 'age',person_age, 'type',upper(input->>'type'),
    'bio',left(coalesce(input->>'bio',''),1000),
    'location',left(coalesce(input->>'location',''),120),
    'photo',coalesce(input->>'photo','')
  );
end $$;

create or replace function public.bc_find_match(profile jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  clean_profile jsonb;
  room by_chance.rooms;
  current_state jsonb;
begin
  if who is null then raise exception 'Sign in to discover people'; end if;
  clean_profile := by_chance.profile(profile);

  -- A short transaction lock covers even the empty queue, so simultaneous first
  -- arrivals can pair with each other instead of opening parallel empty rooms.
  perform pg_advisory_xact_lock(7604213,1);
  select * into room from by_chance.rooms r
    where r.discovery and (who = r.a or who = r.b) and r.stage not in ('passed','ended','closed')
    order by created_at desc limit 1;
  if found then
    current_state := public.bc_room('state', room.code);
    if current_state->>'phase' not in ('passed','ended','closed') then return room.code; end if;
  end if;

  select candidate.* into room from by_chance.rooms candidate
    where candidate.discovery and candidate.stage = 'discover'
      and candidate.b is null and candidate.a <> who
      and case clean_profile->>'showMe'
        when 'men' then candidate.profile_a->>'gender' = 'man'
        when 'women' then candidate.profile_a->>'gender' = 'woman'
        else true end
      and case candidate.profile_a->>'showMe'
        when 'men' then clean_profile->>'gender' = 'man'
        when 'women' then clean_profile->>'gender' = 'woman'
        else true end
      and not exists (
        select 1 from by_chance.rooms previous
        where previous.discovery and (
          (previous.a = who and previous.b = candidate.a)
          or (previous.b = who and previous.a = candidate.a)
        )
      )
    order by by_chance.compatibility(clean_profile->>'type', candidate.profile_a->>'type') desc,
      candidate.created_at, candidate.code
    limit 1 for update of candidate;
  if found then
    perform public.bc_room('join',room.code,clean_profile);
  else
    insert into by_chance.rooms(discovery,a,profile_a) values(true,who,clean_profile)
      returning * into room;
    perform by_chance.touch(room.code);
  end if;
  return room.code;
end $$;
revoke all on function public.bc_find_match(jsonb) from public, anon;
grant execute on function public.bc_find_match(jsonb) to authenticated;
notify pgrst, 'reload schema';
