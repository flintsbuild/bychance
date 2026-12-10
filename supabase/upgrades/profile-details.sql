-- Optional card details for projects that ran the original schema. Safe to repeat.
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

-- Clients with the early schema use a compact compatibility format for card details.
create or replace function public.bc_profile_version() returns integer
language sql immutable set search_path = '' as $$ select 2 $$;
revoke all on function public.bc_profile_version() from public, anon;
grant execute on function public.bc_profile_version() to authenticated;
notify pgrst, 'reload schema';
