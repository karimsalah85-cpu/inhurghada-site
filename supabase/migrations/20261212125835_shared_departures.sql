-- PR 2. No production data changes or defaults for sellable capacity.
begin;
create table public.capacity_resources (
 id uuid primary key default gen_random_uuid(), supplier_id uuid not null references public.suppliers(id),
 name text not null check(length(name) between 1 and 160), kind text not null check(kind in ('boat','vehicle','pool')),
 approved_capacity integer check(approved_capacity between 1 and 500),
 status text not null default 'pending' check(status in ('pending','approved','suspended')),
 created_at timestamptz not null default now()
);
create table public.departures (
 id uuid primary key default gen_random_uuid(), resource_id uuid not null references public.capacity_resources(id),
 service_date date not null, start_time time not null default '00:00',
 capacity integer check(capacity between 1 and 500), reserved integer not null default 0 check(reserved>=0),
 blocked boolean not null default false, check(capacity is null or reserved<=capacity),
 unique(resource_id,service_date,start_time)
);
create table public.supplier_listing_resources (
 tour_slug text primary key, resource_id uuid not null references public.capacity_resources(id),
 active boolean not null default false
);
alter table public.tour_availability add column departure_id uuid references public.departures(id);
alter table public.booking_capacity_reservations alter column availability_id drop not null;
alter table public.booking_capacity_reservations add column departure_id uuid references public.departures(id);
create unique index booking_departure_unique on public.booking_capacity_reservations(booking_id,departure_id) where departure_id is not null;
alter table public.booking_capacity_reservations add constraint reservation_has_slot check (availability_id is not null or departure_id is not null);

create function public.guard_departure_capacity() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.capacity_resources;
begin
 select * into strict r from public.capacity_resources where id=new.resource_id for update;
 if new.capacity>r.approved_capacity or (new.capacity is not null and r.approved_capacity is null) then
  raise exception 'Capacity increase requires approval';
 end if;
 if exists(select 1 from public.departures d where d.resource_id=new.resource_id and d.service_date=new.service_date
   and d.id<>new.id and ((d.start_time='00:00')<>(new.start_time='00:00'))) then
  raise exception 'Whole-day and timed departures cannot share a resource date';
 end if;
 if TG_OP='UPDATE' and old.reserved>0 and (new.resource_id,new.service_date,new.start_time) is distinct from (old.resource_id,old.service_date,old.start_time) then
  raise exception 'A reserved departure cannot be moved';
 end if;
 return new;
end $$;
create trigger departure_capacity_guard before insert or update on public.departures for each row execute function public.guard_departure_capacity();

-- One synchronizer, invoked in the SAME transaction as every booking write,
-- including authenticated admin REST inserts, pax changes and reinstatement.
-- Resources (then departures) lock in UUID order, including old and new legs.
create function public.sync_booking_departures(p_booking_id uuid,p_legs jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare r record; d public.departures; x record; wanted integer; held integer;
begin
 if jsonb_typeof(p_legs)<>'array' then raise exception 'Invalid reservation legs'; end if;
 if exists(select 1 from jsonb_array_elements(p_legs) l where (l->>'places')::integer not between 1 and 500) then raise exception 'Invalid passenger count'; end if;
 for r in
  select c.id from public.capacity_resources c where c.id in (
   select m.resource_id from public.supplier_listing_resources m join jsonb_array_elements(p_legs) l on l->>'slug'=m.tour_slug
   union select old_d.resource_id from public.departures old_d join public.booking_capacity_reservations b on b.departure_id=old_d.id where b.booking_id=p_booking_id
  ) order by c.id for update
 loop null; end loop;
 -- Lazily materialize each departure. No capacity default: a resource without
 -- approved capacity produces an unsellable departure and booking rolls back.
 for x in select distinct m.resource_id,(l->>'date')::date service_date,coalesce(nullif(l->>'time','')::time,'00:00'::time) start_time
  from jsonb_array_elements(p_legs) l join public.supplier_listing_resources m on m.tour_slug=l->>'slug'
  order by m.resource_id,service_date,start_time
 loop
  insert into public.departures(resource_id,service_date,start_time,capacity)
   select x.resource_id,x.service_date,x.start_time,c.approved_capacity from public.capacity_resources c where c.id=x.resource_id
   on conflict(resource_id,service_date,start_time) do nothing;
 end loop;
 for d in select q.* from public.departures q where q.id in (
  select b.departure_id from public.booking_capacity_reservations b where b.booking_id=p_booking_id
  union select z.id from jsonb_array_elements(p_legs) l join public.supplier_listing_resources m on m.tour_slug=l->>'slug'
   join public.departures z on z.resource_id=m.resource_id and z.service_date=(l->>'date')::date and z.start_time=coalesce(nullif(l->>'time','')::time,'00:00'::time)
 ) order by q.id for update
 loop
  select coalesce(sum((l->>'places')::integer),0)::integer into wanted from jsonb_array_elements(p_legs) l
   join public.supplier_listing_resources m on m.tour_slug=l->>'slug'
   where m.resource_id=d.resource_id and (l->>'date')::date=d.service_date and coalesce(nullif(l->>'time','')::time,'00:00'::time)=d.start_time;
  select coalesce(sum(b.places),0)::integer into held from public.booking_capacity_reservations b
   where b.booking_id=p_booking_id and b.departure_id=d.id and b.released_at is null;
  if wanted>held and (d.blocked or d.capacity is null or d.reserved-held+wanted>d.capacity
    or not exists(select 1 from public.capacity_resources c join public.suppliers s on s.id=c.supplier_id where c.id=d.resource_id and c.status='approved' and s.active)
    or exists(select 1 from jsonb_array_elements(p_legs) l join public.supplier_listing_resources m on m.tour_slug=l->>'slug' where m.resource_id=d.resource_id and not m.active)
    or not exists(select 1 from public.site_settings where key='marketplace_enabled' and value='true'::jsonb)) then
   raise exception 'This departure is unavailable or has insufficient capacity';
  end if;
  update public.departures set reserved=reserved-held+wanted where id=d.id;
  if wanted=0 then
   update public.booking_capacity_reservations set released_at=coalesce(released_at,now()) where booking_id=p_booking_id and departure_id=d.id;
  else
   insert into public.booking_capacity_reservations(booking_id,departure_id,places) values(p_booking_id,d.id,wanted)
    on conflict(booking_id,departure_id) where departure_id is not null do update set places=excluded.places,released_at=null;
  end if;
 end loop;
end $$;
create function public.booking_departure_trigger() returns trigger
language plpgsql security definer set search_path='' as $$
declare legs jsonb; b public.bookings;
begin
 b:=case when TG_OP='DELETE' then old else new end;
 if TG_OP='DELETE' or b.status='cancelled' then legs:='[]';
 elsif b.tour_slug='multi-trip' then
  select coalesce(jsonb_agg(jsonb_build_object('slug',coalesce(t->>'slug',t->>'tour_slug'),'date',t->>'date','time',coalesce(t->>'time',''),'places',coalesce(t->>'guests',t->>'places',b.guests::text))),'[]') into legs
   from jsonb_array_elements(coalesce(b.pricing_snapshot->'trips','[]')) t;
 else legs:=jsonb_build_array(jsonb_build_object('slug',b.tour_slug,'date',b.date,'time',b.start_time,'places',b.guests)); end if;
 perform public.sync_booking_departures(b.id,legs);
 return b;
end $$;
create trigger booking_departures after insert or update of tour_slug,date,start_time,guests,status,pricing_snapshot on public.bookings for each row execute function public.booking_departure_trigger();
create trigger booking_departures_delete before delete on public.bookings for each row execute function public.booking_departure_trigger();

-- Keep legacy availability release/reinstate separate from departure holds.
-- These two exact predicates are from the preceding deployed function.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('public.release_booking_capacity()'::regprocedure);
 definition:=replace(definition,'where booking_id=old.id and released_at is null','where booking_id=old.id and released_at is null and departure_id is null');
 definition:=replace(definition,'where booking_id=new.id and released_at is not null','where booking_id=new.id and released_at is not null and departure_id is null');
 execute definition;
end $$;

-- Restrict configuration to operations; supplier closures use scoped RPCs later.
alter table public.capacity_resources enable row level security;
alter table public.departures enable row level security;
alter table public.supplier_listing_resources enable row level security;
do $$ declare t text; begin foreach t in array array['capacity_resources','departures','supplier_listing_resources'] loop
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select,insert,update on public.%I to authenticated,service_role',t);
 execute format('create policy "Operations configure marketplace" on public.%I for all to authenticated using(public.admin_has_permission(''operations'')) with check(public.admin_has_permission(''operations''))',t);
end loop; end $$;
revoke all on function public.sync_booking_departures(uuid,jsonb) from public,anon,authenticated;
revoke all on function public.booking_departure_trigger() from public,anon,authenticated;
revoke all on function public.guard_departure_capacity() from public,anon,authenticated;
commit;
