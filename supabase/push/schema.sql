-- Optional hosted Web Push setup. Apply once, after the By Chance base migration.
create table by_chance.push_subscriptions (
  code text references by_chance.rooms(code) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  subscription jsonb not null,
  primary key (code, user_id)
);

create table by_chance.push_deliveries (
  code text,
  user_id uuid,
  attempt integer,
  lease_until timestamptz not null,
  delivered boolean not null default false,
  primary key (code, user_id, attempt),
  foreign key (code, user_id) references by_chance.push_subscriptions on delete cascade
);

create function public.bc_push_save(room_code text, subscription jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  who uuid := auth.uid();
begin
  if who is null or not exists (
    select from by_chance.rooms r where r.code = room_code and who in (r.a,r.b)
  ) then raise exception 'Enter this room to enable alerts'; end if;
  if subscription is null then
    delete from by_chance.push_subscriptions s where s.code = room_code and s.user_id = who;
    return;
  end if;
  if jsonb_typeof(subscription) is distinct from 'object' or length(subscription::text) > 6000
    or coalesce(subscription->>'endpoint','') !~ '^https://'
    or coalesce(subscription->'keys'->>'p256dh','') !~ '^[A-Za-z0-9_-]{87}={0,2}$'
    or coalesce(subscription->'keys'->>'auth','') !~ '^[A-Za-z0-9_-]{22}={0,2}$'
    or left(coalesce(subscription->>'path',''),1) <> '/'
    or left(subscription->>'path',2) = '//' then
    raise exception 'Invalid push subscription';
  end if;
  insert into by_chance.push_subscriptions values (room_code, who, subscription)
    on conflict (code,user_id) do update set subscription = excluded.subscription;
end $$;
revoke all on function public.bc_push_save(text,jsonb) from public,anon;
grant execute on function public.bc_push_save(text,jsonb) to authenticated;

-- The scheduler advances the same stored deadlines as a room refresh. Leases
-- prevent concurrent jobs from sending twice while allowing a failed job to retry.
create function public.bc_push_claim()
returns table(room_code text, member uuid, chance integer, expires_ms bigint, destination jsonb)
language plpgsql security definer set search_path = '' as $$
declare
  old_room by_chance.rooms;
  r by_chance.rooms;
  moment timestamptz := clock_timestamp();
begin
  for old_room in select q.* from by_chance.rooms q
    where ((q.stage='matched' and q.next_at<=moment) or (q.stage='ringing' and q.expires_at<=moment))
      and exists (select from by_chance.push_subscriptions p where p.code=q.code)
    limit 100 for update of q skip locked
  loop
    r := by_chance.advance(old_room,moment);
    update by_chance.rooms q set stage=r.stage, attempt=r.attempt, next_at=r.next_at,
      expires_at=r.expires_at, joined_a=r.joined_a, joined_b=r.joined_b,
      revision=q.revision+1 where q.code=r.code;
    if r.attempt<>old_room.attempt or r.stage='closed' then
      delete from by_chance.signals s where s.code=r.code;
    end if;
    perform by_chance.touch(r.code);
  end loop;
  return query
    with due as (
      select p.code,p.user_id,q.attempt,q.expires_at,p.subscription
      from by_chance.push_subscriptions p join by_chance.rooms q on q.code=p.code
      left join by_chance.push_deliveries d on d.code=p.code and d.user_id=p.user_id and d.attempt=q.attempt
      where q.stage='ringing' and q.expires_at>moment
        and not (case when p.user_id=q.a then q.joined_a else q.joined_b end)
        and (d.code is null or (not d.delivered and d.lease_until<=moment))
      order by q.expires_at limit 40
    ), claimed as (
      insert into by_chance.push_deliveries(code,user_id,attempt,lease_until)
        select due.code,due.user_id,due.attempt,moment+interval '12 seconds' from due
      on conflict (code,user_id,attempt) do update set lease_until=excluded.lease_until
        where not by_chance.push_deliveries.delivered and by_chance.push_deliveries.lease_until<=moment
      returning code,user_id,attempt
    )
    select due.code,due.user_id,due.attempt,floor(extract(epoch from due.expires_at)*1000)::bigint,due.subscription
    from due join claimed using(code,user_id,attempt);
end $$;

create function public.bc_push_finish(room_code text, member uuid, chance integer, endpoint text, gone boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if gone then
    delete from by_chance.push_subscriptions p where p.code=room_code and p.user_id=member
      and p.subscription->>'endpoint'=endpoint;
  else
    update by_chance.push_deliveries d set delivered=true where d.code=room_code and d.user_id=member and d.attempt=chance;
  end if;
end $$;
revoke all on function public.bc_push_claim(), public.bc_push_finish(text,uuid,integer,text,boolean)
  from public, anon, authenticated;
grant execute on function public.bc_push_claim(), public.bc_push_finish(text,uuid,integer,text,boolean) to service_role;
