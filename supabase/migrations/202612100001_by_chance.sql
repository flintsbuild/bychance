-- Only room members can read profiles, vote, join, or relay call signals.
-- The Realtime publication carries change notices. Private RPCs retrieve the data.
create schema if not exists by_chance;
revoke all on schema by_chance from public, anon, authenticated;

create table by_chance.rooms (
  code text primary key default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 14)),
  pair_key text unique,
  revision bigint not null default 1,
  a uuid references auth.users(id) on delete cascade,
  b uuid references auth.users(id) on delete cascade,
  profile_a jsonb,
  profile_b jsonb,
  vote_a boolean,
  vote_b boolean,
  stage text not null default 'discover'
    check (stage in ('discover','passed','matched','ringing','calling','closed','ended')),
  attempt integer not null default 0 check (attempt between 0 and 3),
  next_at timestamptz,
  expires_at timestamptz,
  call_ends_at timestamptz,
  joined_a boolean not null default false,
  joined_b boolean not null default false,
  check (a is null or b is null or a <> b)
);

create table by_chance.signals (
  id bigint generated always as identity primary key,
  code text not null references by_chance.rooms(code) on delete cascade,
  attempt integer not null,
  sender uuid not null,
  payload jsonb not null
);
create index signals_replay on by_chance.signals(code, attempt, id);

create table public.bc_room_updates (
  code text primary key references by_chance.rooms(code) on delete cascade,
  revision bigint not null default 1
);
alter table public.bc_room_updates enable row level security;
revoke all on public.bc_room_updates from public, anon, authenticated;
grant select on public.bc_room_updates to authenticated;

create function public.bc_is_member(room_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from by_chance.rooms
    where code = room_code and (select auth.uid()) in (a,b)
  )
$$;
revoke all on function public.bc_is_member(text) from public, anon;
grant execute on function public.bc_is_member(text) to authenticated;
create policy member_updates on public.bc_room_updates for select to authenticated
  using (public.bc_is_member(code));

do $$
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime')
     and not exists (select from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bc_room_updates') then
    alter publication supabase_realtime add table public.bc_room_updates;
  end if;
end $$;

create function by_chance.touch(room_code text)
returns void language sql set search_path = '' as $$
  insert into public.bc_room_updates(code) values (room_code)
  on conflict (code) do update set revision = public.bc_room_updates.revision + 1
$$;

create function by_chance.profile(input jsonb)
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

-- Use persisted deadlines so sleeping phones and closed tabs still miss expired offers.
-- Short, randomized intervals make all three offers practical in a live demo.
create function by_chance.advance(r by_chance.rooms, moment timestamptz)
returns by_chance.rooms language plpgsql set search_path = '' as $$
begin
  loop
    if r.stage = 'matched' and r.next_at <= moment then
      r.stage := 'ringing';
      r.attempt := r.attempt + 1;
      r.expires_at := r.next_at + interval '45 seconds';
      r.next_at := null;
    elsif r.stage = 'ringing' and r.expires_at <= moment then
      r.joined_a := false;
      r.joined_b := false;
      if r.attempt >= 3 then
        r.stage := 'closed';
      else
        r.stage := 'matched';
        r.next_at := r.expires_at + make_interval(secs => 20 + random() * 25);
      end if;
      r.expires_at := null;
    elsif r.stage = 'calling' and r.call_ends_at <= moment then
      r.stage := 'ended';
      r.joined_a := false;
      r.joined_b := false;
    else
      return r;
    end if;
  end loop;
end $$;

create function by_chance.snapshot(r by_chance.rooms, who uuid)
returns jsonb language plpgsql stable set search_path = '' as $$
declare
  is_a boolean := r.a is not distinct from who;
  joined_self boolean := case when is_a then r.joined_a else r.joined_b end;
  peer_id uuid := case when is_a then r.b else r.a end;
  phase text := r.stage;
begin
  if peer_id is null then phase := 'waiting';
  elsif phase = 'ringing' and joined_self then phase := 'connecting';
  end if;
  return jsonb_build_object(
    'room',r.code,
    'me',(case when is_a then r.profile_a else r.profile_b end) || jsonb_build_object('id',who),
    'peer',case when peer_id is not null then
      (case when is_a then r.profile_b else r.profile_a end) || jsonb_build_object('id',peer_id) end,
    'mySwipe',case when is_a then r.vote_a else r.vote_b end,
    'phase',phase,'attempt',r.attempt,
    'nextAt',floor(extract(epoch from r.next_at)*1000)::bigint,
    'expiresAt',floor(extract(epoch from r.expires_at)*1000)::bigint,
    'callEndsAt',floor(extract(epoch from r.call_ends_at)*1000)::bigint,
    'joined',joined_self,'peerJoined',case when is_a then r.joined_b else r.joined_a end
  );
end $$;

create function public.bc_room(
  action text,
  room_code text default null,
  profile jsonb default null,
  pair_key text default null,
  seat text default null,
  liked boolean default null,
  signal jsonb default null,
  after_id bigint default 0,
  known_revision bigint default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
  r by_chance.rooms;
  original by_chance.rooms;
  moment timestamptz;
  is_a boolean;
  clean_profile jsonb;
  replay jsonb;
begin
  if who is null then raise exception 'Sign in before entering a room'; end if;

  if action = 'create' then
    insert into by_chance.rooms(a,profile_a) values (who,by_chance.profile(profile)) returning * into r;
    perform by_chance.touch(r.code);
    return to_jsonb(r.code);
  elsif action = 'pair' then
    if coalesce(pair_key,'') !~ '^[A-Za-z0-9_-]{12,128}$' or seat is null or seat not in ('a','b') then
      raise exception 'Invalid pair invitation';
    end if;
    clean_profile := by_chance.profile(profile);
    insert into by_chance.rooms(pair_key) values (bc_room.pair_key)
      on conflict on constraint rooms_pair_key_key do nothing;
    select * into strict r from by_chance.rooms x where x.pair_key = bc_room.pair_key for update;
    original := r;
    if seat = 'a' and r.b is distinct from who and (r.a is null or r.a = who) then
      r.a := who;
      r.profile_a := clean_profile;
    elsif seat = 'b' and r.a is distinct from who and (r.b is null or r.b = who) then
      r.b := who;
      r.profile_b := clean_profile;
    else
      raise exception 'That seat already has a participant. Open the other invitation in a separate browser.';
    end if;
  else
    select * into r from by_chance.rooms x where x.code = upper(trim(room_code)) for update;
    if not found then raise exception 'Room unavailable'; end if;
    original := r;
    if action = 'join' and r.pair_key is null and r.b is null and r.a is distinct from who then
      r.b := who;
      r.profile_b := by_chance.profile(profile);
    elsif r.a is distinct from who and r.b is distinct from who then
      raise exception 'Room unavailable';
    end if;
  end if;

  moment := clock_timestamp();
  r := by_chance.advance(r,moment);
  is_a := r.a is not distinct from who;
  if action = 'swipe' then
    if liked is null or r.a is null or r.b is null then raise exception 'A participant is missing'; end if;
    if r.stage = 'discover' then
      if is_a and r.vote_a is null then r.vote_a := liked;
      elsif not is_a and r.vote_b is null then r.vote_b := liked;
      end if;
      if r.vote_a = false or r.vote_b = false then r.stage := 'passed';
      elsif r.vote_a and r.vote_b then
        r.stage := 'matched';
        r.next_at := moment + make_interval(secs => 20 + random() * 25);
      end if;
    end if;
  elsif action = 'trigger' then
    if r.stage = 'matched' then
      r.next_at := moment;
      r := by_chance.advance(r,moment);
    end if;
  elsif action = 'join_call' then
    if r.stage = 'ringing' then
      if is_a then r.joined_a := true; else r.joined_b := true; end if;
      if r.joined_a and r.joined_b then
        r.stage := 'calling';
        r.call_ends_at := moment + interval '3 minutes';
        r.expires_at := null;
      end if;
    end if;
  elsif action = 'leave_call' then
    if r.stage = 'calling' then
      r.stage := 'ended';
      r.joined_a := false;
      r.joined_b := false;
    elsif r.stage = 'ringing' then
      if is_a then r.joined_a := false; else r.joined_b := false; end if;
    end if;
  elsif action = 'signal' then
    if r.stage in ('ringing','calling') and (case when is_a then r.joined_a else r.joined_b end) then
      if jsonb_typeof(signal) is distinct from 'object' or length(signal::text) > 96000 then
        raise exception 'Invalid call signal';
      end if;
      if (select count(*) from by_chance.signals s where s.code=r.code and s.attempt=r.attempt) >= 512 then
        raise exception 'Too many signals for this call';
      end if;
      insert into by_chance.signals(code,attempt,sender,payload) values (r.code,r.attempt,who,signal);
      perform by_chance.touch(r.code);
    end if;
  elsif action not in ('state','sync','join','pair') or action is null then
    raise exception 'Unknown action';
  end if;

  if r is distinct from original then
    r.revision := r.revision + 1;
    if r.attempt <> original.attempt or r.stage in ('closed','ended','passed') then
      delete from by_chance.signals s where s.code=r.code;
    end if;
    update by_chance.rooms set revision=r.revision, a=r.a, b=r.b, profile_a=r.profile_a, profile_b=r.profile_b,
      vote_a=r.vote_a, vote_b=r.vote_b, stage=r.stage, attempt=r.attempt, next_at=r.next_at,
      expires_at=r.expires_at, call_ends_at=r.call_ends_at, joined_a=r.joined_a, joined_b=r.joined_b
      where code=r.code;
    perform by_chance.touch(r.code);
  end if;
  if action = 'pair' then return to_jsonb(r.code); end if;
  if action = 'signal' then return 'true'::jsonb; end if;
  if action = 'sync' then
    if r.stage in ('ringing','calling') and (case when is_a then r.joined_a else r.joined_b end) then
      select jsonb_agg(jsonb_build_object('id',s.id,'payload',s.payload) order by s.id)
      into replay from by_chance.signals s
      where s.code=r.code and s.attempt=r.attempt and s.sender<>who and s.id>coalesce(after_id,0);
    end if;
    -- Avoid retransmitting both portrait images during idle polls and ICE exchanges.
    return jsonb_build_object('revision',r.revision,
      'state',case when r.revision is distinct from known_revision then by_chance.snapshot(r,who) end,
      'signals',coalesce(replay,'[]'::jsonb));
  end if;
  return by_chance.snapshot(r,who);
end $$;

revoke all on function public.bc_room(text,text,jsonb,text,text,boolean,jsonb,bigint,bigint) from public, anon;
grant execute on function public.bc_room(text,text,jsonb,text,text,boolean,jsonb,bigint,bigint) to authenticated;

-- Queue the authenticated participant or introduce them to one compatible person.
-- Invitation rooms stay private. Rejoining an active discovery room is idempotent.
alter table by_chance.rooms add column discovery boolean not null default false;
alter table by_chance.rooms add column created_at timestamptz not null default now();
create index discovery_waiting on by_chance.rooms(created_at)
  where discovery and b is null and stage = 'discover';

create function by_chance.compatibility(first_type text, second_type text)
returns integer language sql immutable strict set search_path = '' as $$
  select 58
    + case when substr(first_type,1,1) <> substr(second_type,1,1) then 11 else 6 end
    + case when substr(first_type,2,1) = substr(second_type,2,1) then 14 else 3 end
    + case when substr(first_type,3,1) <> substr(second_type,3,1) then 7 else 5 end
    + case when substr(first_type,4,1) <> substr(second_type,4,1) then 7 else 4 end
$$;

create function public.bc_find_match(profile jsonb)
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

-- Clients with the early schema use a compact compatibility format for card details.
create or replace function public.bc_profile_version() returns integer
language sql immutable set search_path = '' as $$ select 2 $$;
revoke all on function public.bc_profile_version() from public, anon;
grant execute on function public.bc_profile_version() to authenticated;
notify pgrst, 'reload schema';
