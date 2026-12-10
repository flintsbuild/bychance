-- For projects that already ran the base By Chance schema. Safe to run again.
-- Queue the authenticated participant or introduce them to one compatible person.
-- Invitation rooms stay private. Rejoining an active discovery room is idempotent.
alter table by_chance.rooms add column if not exists discovery boolean not null default false;
alter table by_chance.rooms add column if not exists created_at timestamptz not null default now();
create index if not exists discovery_waiting on by_chance.rooms(created_at)
  where discovery and b is null and stage = 'discover';

create or replace function by_chance.compatibility(first_type text, second_type text)
returns integer language sql immutable strict set search_path = '' as $$
  select 58
    + case when substr(first_type,1,1) <> substr(second_type,1,1) then 11 else 6 end
    + case when substr(first_type,2,1) = substr(second_type,2,1) then 14 else 3 end
    + case when substr(first_type,3,1) <> substr(second_type,3,1) then 7 else 5 end
    + case when substr(first_type,4,1) <> substr(second_type,4,1) then 7 else 4 end
$$;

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
