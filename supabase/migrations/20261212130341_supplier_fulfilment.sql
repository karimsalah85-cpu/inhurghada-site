-- PR 7–9. Per-leg fulfilment, masked session RPCs and durable outbox.
begin;
alter table public.bookings add column supplier_fulfilment_state text not null default 'ops'
 check(supplier_fulfilment_state in ('ops','awaiting_suppliers','confirmed','awaiting_ops_resolution','released'));
create table public.supplier_fulfilment_requests (
 id uuid primary key default gen_random_uuid(),booking_id uuid not null references public.bookings(id),
 supplier_id uuid not null references public.supplier_accounts(supplier_id),departure_id uuid not null references public.departures(id),
 leg_key text not null, tour_slug text not null, adults integer not null,children integer not null,
 state text not null default 'pending' check(state in ('pending','accepted','declined','timed_out','cancelled')),
 deadline timestamptz not null,departure_at timestamptz not null,version integer not null default 1,
 net_cost numeric(14,2) not null check(net_cost>=0),net_currency text not null,
 ops_note text check(length(ops_note)<=1000),reply text check(length(reply)<=1000),
 created_at timestamptz not null default now(),responded_at timestamptz,
 unique(booking_id,leg_key)
);
create table public.supplier_notification_outbox (
 id uuid primary key default gen_random_uuid(),supplier_id uuid references public.supplier_accounts(supplier_id),
 event_key text not null unique,kind text not null check(kind in ('request','decline','timeout','escalation','closure','document_expiry','manifest','reply')),
 reference text,request_id uuid references public.supplier_fulfilment_requests(id),
 language text not null default 'en',state text not null default 'pending' check(state in ('pending','sending','sent','failed')),
 attempts integer not null default 0 check(attempts between 0 and 8),available_at timestamptz not null default now(),
 lease_at timestamptz,sent_at timestamptz,last_error text,created_at timestamptz not null default now()
);
create index supplier_outbox_pending on public.supplier_notification_outbox(available_at) where state in ('pending','failed');
create index supplier_requests_deadline on public.supplier_fulfilment_requests(deadline) where state='pending';
create function marketplace_private.departure_sellable(p_resource uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.capacity_resources c where c.id=p_resource and c.status='approved' and c.approved_capacity is not null and marketplace_private.approved(c.supplier_id))
$$;
-- Add supplier approval/document expiry to the common capacity gate.
do $$ declare definition text; begin
 definition:=pg_get_functiondef('public.sync_booking_departures(uuid,jsonb)'::regprocedure);
 definition:=replace(definition,'d.blocked or d.capacity is null','d.blocked or d.capacity is null or not marketplace_private.departure_sellable(d.resource_id)');
 execute definition;
end $$;
insert into public.site_settings(key,value,category,public,description) values
 ('marketplace_response_hours','3','operations',false,'Normal supplier response deadline in hours'),
 ('marketplace_near_response_hours','1','operations',false,'Near-departure response deadline in hours'),
 ('marketplace_near_departure_hours','24','operations',false,'Near-departure window in hours') on conflict(key) do nothing;
create function marketplace_private.response_deadline(p_departure timestamptz) returns timestamptz language plpgsql stable security definer set search_path='' as $$
declare normal numeric:=3;near_response numeric:=1;near_window numeric:=24;v jsonb;
begin
 select value into v from public.site_settings where key='marketplace_response_hours';if jsonb_typeof(v)='number' and v::numeric between 0.08333 and 24 then normal:=v::numeric;end if;
 select value into v from public.site_settings where key='marketplace_near_response_hours';if jsonb_typeof(v)='number' and v::numeric between 0.08333 and 24 then near_response:=v::numeric;end if;
 select value into v from public.site_settings where key='marketplace_near_departure_hours';if jsonb_typeof(v)='number' and v::numeric between 1 and 168 then near_window:=v::numeric;end if;
 return least(p_departure,now()+interval '1 hour'*case when p_departure<=now()+interval '1 hour'*near_window then near_response else normal end);
end $$;
create function marketplace_private.sync_requests(p_booking uuid) returns void language plpgsql security definer set search_path='' as $$
declare b public.bookings;l jsonb;legs jsonb;c public.capacity_resources;d public.departures;p public.supplier_prices;
 n integer:=0;ad integer;ch integer;dt timestamptz;req public.supplier_fulfilment_requests;key text;
begin
 select * into strict b from public.bookings where id=p_booking;
 if b.status='cancelled' then
  update public.supplier_fulfilment_requests set state='cancelled',version=version+1 where booking_id=b.id and state<>'cancelled';return;
 end if;
 if b.tour_slug='multi-trip' then legs:=coalesce(b.pricing_snapshot->'trips','[]');
 else legs:=jsonb_build_array(jsonb_build_object('slug',b.tour_slug,'date',b.date,'time',b.start_time,'guests',b.guests,'participants',jsonb_build_object('adults',case when b.adults+b.youth+b.infants=0 then b.guests else b.adults end,'youth',b.youth,'infants',b.infants)));end if;
 for l in select * from jsonb_array_elements(legs) loop
  key:=n::text;n:=n+1;
  select r.* into c from public.supplier_listing_resources m join public.capacity_resources r on r.id=m.resource_id where m.tour_slug=coalesce(l->>'slug',l->>'tour_slug');
  if not found then continue; end if;
  select * into strict d from public.departures where resource_id=c.id and service_date=(l->>'date')::date and start_time=coalesce(nullif(l->>'time','')::time,'00:00');
  ad:=coalesce((l->'participants'->>'adults')::integer,(l->>'guests')::integer,0);
  ch:=coalesce((l->'participants'->>'youth')::integer,0)+coalesce((l->'participants'->>'infants')::integer,0);
  -- Midnight is a whole-day sentinel; use the beginning of that service date.
  dt:=(d.service_date+d.start_time) at time zone 'Africa/Cairo';
  select * into req from public.supplier_fulfilment_requests where booking_id=b.id and leg_key=key for update;
  if found then
   if req.departure_id=d.id and req.adults=ad and req.children=ch and req.state<>'cancelled' then continue; end if;
   if req.supplier_id<>c.supplier_id then raise exception 'Provider changes require operations resolution';end if;
   update public.supplier_fulfilment_requests set state='cancelled',version=version+1 where id=req.id;
  end if;
  if dt<=now() then raise exception 'Departure has already started'; end if;
  select * into p from public.supplier_prices where supplier_id=c.supplier_id and tour_slug=coalesce(l->>'slug',l->>'tour_slug')
   and (valid_from is null or valid_from<=current_date) and (valid_to is null or valid_to>=current_date)
   order by valid_from desc nulls last,created_at desc limit 1;
  if not found or p.cost_percent is not null then raise exception 'Approved supplier NET price required'; end if;
  insert into public.supplier_fulfilment_requests(booking_id,supplier_id,departure_id,leg_key,tour_slug,adults,children,deadline,departure_at,net_cost,net_currency)
   values(b.id,c.supplier_id,d.id,key,coalesce(l->>'slug',l->>'tour_slug'),ad,ch,
    marketplace_private.response_deadline(dt),dt,
    ad*p.adult_cost+ch*coalesce(p.youth_cost,p.adult_cost)+coalesce(p.fixed_cost,0),p.currency)
   on conflict(booking_id,leg_key) do update set supplier_id=excluded.supplier_id,departure_id=excluded.departure_id,tour_slug=excluded.tour_slug,
    adults=excluded.adults,children=excluded.children,state='pending',deadline=excluded.deadline,departure_at=excluded.departure_at,
    net_cost=public.supplier_fulfilment_requests.net_cost,net_currency=public.supplier_fulfilment_requests.net_currency,reply=null,version=public.supplier_fulfilment_requests.version+1
   returning * into req;
  insert into public.supplier_notification_outbox(supplier_id,event_key,kind,reference,request_id,language)
   select c.supplier_id,'request:'||req.id||':'||req.version,'request',b.reference,req.id,a.language from public.supplier_accounts a where supplier_id=c.supplier_id on conflict(event_key) do nothing;
 end loop;
 if exists(select 1 from public.supplier_fulfilment_requests where booking_id=b.id and state='pending') and (b.supplier_fulfilment_state<>'awaiting_suppliers' or b.status<>'new') then
  update public.bookings set supplier_fulfilment_state='awaiting_suppliers',status='new' where id=b.id;
 end if;
end $$;
create function marketplace_private.request_trigger() returns trigger language plpgsql security definer set search_path='' as $$
begin perform marketplace_private.sync_requests(new.id);return new;end $$;
-- Runs after booking_departures alphabetically: requests, holds and booking share one transaction.
create trigger marketplace_requests after insert or update of tour_slug,date,start_time,guests,status,pricing_snapshot on public.bookings for each row execute function marketplace_private.request_trigger();

create function marketplace_private.request_view(p_request uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select public.mask_supplier_booking(to_jsonb(b)||jsonb_build_object(
  'pickup_hotel',h.name,'pickup_zone',z.name,'pickup_time',left(zt.pickup_time::text,5),
  'safe_trip',coalesce(ci.title,r.tour_slug),'date',d.service_date,'adults',r.adults,'youth',r.children,'infants',0,
  'status',r.state,'ops_note_for_supplier',r.ops_note))
 from public.supplier_fulfilment_requests r join public.bookings b on b.id=r.booking_id join public.departures d on d.id=r.departure_id
 left join public.hotels h on h.active and lower(btrim(b.hotel))=lower(h.name)
 left join public.pickup_zones z on z.id=h.zone_id
 left join public.zone_pickup_times zt on zt.zone_id=z.id and zt.tour_slug=r.tour_slug
 left join public.content_items ci on ci.content_type='tour' and ci.slug=r.tour_slug and ci.locale=coalesce((select language from public.supplier_accounts where supplier_id=r.supplier_id),'en')
 where r.id=p_request
$$;
create function public.supplier_portal_bookings(p_supplier uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when marketplace_private.member(p_supplier) and marketplace_private.approved(p_supplier) then coalesce(jsonb_agg(jsonb_build_object(
 'id',r.id,'state',r.state,'version',r.version,'deadline',r.deadline,'departure_at',r.departure_at,'view',marketplace_private.request_view(r.id)) order by r.departure_at),'[]') else null end
 from public.supplier_fulfilment_requests r where r.supplier_id=p_supplier and r.state<>'cancelled'
 and ((marketplace_private.member(p_supplier,array['owner','staff']) and r.departure_at>=now()-interval '1 day')
  or (marketplace_private.member(p_supplier,array['guide']) and r.state='accepted' and (r.departure_at at time zone 'Africa/Cairo')::date=(now() at time zone 'Africa/Cairo')::date))
$$;
create function public.supplier_reply_request(p_id uuid,p_version integer,p_action text,p_reason text) returns boolean
language plpgsql security definer set search_path='' as $$
declare r public.supplier_fulfilment_requests;b public.bookings;
begin
 -- Lock booking first everywhere, then its requests: concurrent provider replies serialize.
 select q.* into b from public.bookings q join public.supplier_fulfilment_requests f on f.booking_id=q.id where f.id=p_id for update of q;
 select * into r from public.supplier_fulfilment_requests where id=p_id for update;
 if not found or not marketplace_private.member(r.supplier_id,array['owner','staff']) or not marketplace_private.approved(r.supplier_id)
  or r.state<>'pending' or r.version<>p_version or r.deadline<=now() or b.status='cancelled' then return false;end if;
 if p_action is null or p_action not in ('accept','decline') or length(coalesce(p_reason,''))>1000 or (p_action='decline' and length(btrim(coalesce(p_reason,'')))<3) then return false;end if;
 update public.supplier_fulfilment_requests set state=case p_action when 'accept' then 'accepted' else 'declined' end,reply=nullif(btrim(p_reason),''),responded_at=now(),version=version+1 where id=p_id;
 if p_action='decline' then
  update public.bookings set supplier_fulfilment_state='awaiting_ops_resolution' where id=b.id;
 elsif not exists(select 1 from public.supplier_fulfilment_requests where booking_id=b.id and state not in ('accepted','cancelled')) then
  update public.bookings set supplier_fulfilment_state='confirmed',status='confirmed' where id=b.id;
 end if;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(r.supplier_id,auth.uid(),'booking_'||p_action,jsonb_build_object('id',p_id,'version',p_version));
 insert into public.supplier_notification_outbox(event_key,kind,reference,request_id) values('reply:'||p_id||':'||p_version,case p_action when 'decline' then 'decline' else 'reply' end,b.reference,p_id) on conflict(event_key) do nothing;
 return true;
end $$;
create function public.supplier_set_departure(p_supplier uuid,p_resource uuid,p_date date,p_time time,p_capacity integer,p_blocked boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare c public.capacity_resources;d public.departures;b record;
begin
 if not marketplace_private.member(p_supplier,array['owner','staff']) or not marketplace_private.approved(p_supplier) then return false;end if;
 select * into c from public.capacity_resources where id=p_resource and supplier_id=p_supplier for update;
 if not found then return false;end if;
 if p_capacity>c.approved_capacity or p_capacity not between 1 and 500 then raise exception 'Request an admin capacity increase';end if;
 insert into public.departures(resource_id,service_date,start_time,capacity,blocked) values(p_resource,p_date,coalesce(p_time,'00:00'),p_capacity,p_blocked)
 on conflict(resource_id,service_date,start_time) do update set capacity=excluded.capacity,blocked=excluded.blocked returning * into d;
 if p_blocked then
  for b in select distinct q.reference from public.bookings q join public.booking_capacity_reservations r on r.booking_id=q.id where r.departure_id=d.id and r.released_at is null loop
   insert into public.supplier_notification_outbox(event_key,kind,reference) values('closure:'||d.id||':'||b.reference||':'||extract(epoch from now()),'closure',b.reference) on conflict(event_key) do nothing;
  end loop;
 end if;
 return true;
end $$;
create function public.marketplace_tick() returns void language plpgsql security definer set search_path='' as $$
#variable_conflict use_column
declare r public.supplier_fulfilment_requests;b public.bookings;a record;local_now timestamp:=now() at time zone 'Africa/Cairo';
begin
 if not marketplace_private.enabled() then return;end if;
 perform 1 from public.bookings q where q.id in(select booking_id from public.supplier_fulfilment_requests where (state='pending' and deadline<=now()) or (state in ('declined','timed_out') and departure_at<=now())) order by q.id for update;
 for b in select q.* from public.bookings q where q.id in(select booking_id from public.supplier_fulfilment_requests where state='pending' and deadline<=now()) order by q.id for update loop
  for r in select * from public.supplier_fulfilment_requests where booking_id=b.id and state='pending' and deadline<=now() order by id for update loop
   update public.supplier_fulfilment_requests set state='timed_out',version=version+1 where id=r.id;
   update public.bookings set supplier_fulfilment_state='awaiting_ops_resolution' where id=b.id;
   insert into public.supplier_notification_outbox(event_key,kind,reference,request_id) values('timeout:'||r.id,'timeout',b.reference,r.id) on conflict(event_key) do nothing;
  end loop;
 end loop;
 insert into public.supplier_notification_outbox(event_key,kind,reference,request_id)
 select 'escalation:'||r.id,'escalation',b.reference,r.id from public.supplier_fulfilment_requests r join public.bookings b on b.id=r.booking_id
 where r.state in ('declined','timed_out') and coalesce(r.responded_at,r.deadline)<=now()-interval '2 hours' and b.supplier_fulfilment_state='awaiting_ops_resolution' on conflict(event_key) do nothing;
 -- Release unresolved individual legs at departure, without cancelling the guest booking.
 perform 1 from public.capacity_resources c where c.id in(select d.resource_id from public.departures d join public.supplier_fulfilment_requests f on f.departure_id=d.id where f.state in ('declined','timed_out') and f.departure_at<=now()) order by c.id for update;
 perform 1 from public.departures d where d.id in(select departure_id from public.supplier_fulfilment_requests where state in ('declined','timed_out') and departure_at<=now()) order by d.id for update;
 for b in select q.* from public.bookings q where q.supplier_fulfilment_state='awaiting_ops_resolution' and exists(select 1 from public.supplier_fulfilment_requests r where r.booking_id=q.id and r.departure_at<=now()) order by q.id for update loop
  perform 1 from public.capacity_resources c where c.id in(select d.resource_id from public.departures d join public.supplier_fulfilment_requests f on f.departure_id=d.id where f.booking_id=b.id and f.state in ('declined','timed_out') and f.departure_at<=now()) order by c.id for update;
  perform 1 from public.departures d where d.id in(select departure_id from public.supplier_fulfilment_requests where booking_id=b.id and state in ('declined','timed_out') and departure_at<=now()) order by d.id for update;
  for r in select * from public.supplier_fulfilment_requests where booking_id=b.id and state in ('declined','timed_out') and departure_at<=now() order by departure_id,id loop
   perform 1 from public.capacity_resources c join public.departures d on d.resource_id=c.id where d.id=r.departure_id for update of c;
   perform 1 from public.departures where id=r.departure_id for update;
   update public.departures d set reserved=d.reserved-x.places from public.booking_capacity_reservations x where x.booking_id=b.id and x.departure_id=d.id and d.id=r.departure_id and x.released_at is null;
   update public.booking_capacity_reservations set released_at=now() where booking_id=b.id and departure_id=r.departure_id and released_at is null;
  end loop;
 end loop;
 for a in select * from public.supplier_accounts where state='approved' and not marketplace_private.approved(supplier_id) loop
  insert into public.supplier_notification_outbox(supplier_id,event_key,kind,language) values(a.supplier_id,'expiry:'||a.supplier_id||':'||local_now::date,'document_expiry',a.language) on conflict(event_key) do nothing;
 insert into public.supplier_notification_outbox(event_key,kind,reference) values('expiry-ops:'||a.supplier_id||':'||local_now::date,'document_expiry',a.business_name) on conflict(event_key) do nothing;
 end loop;
 -- Africa/Cairo conversion observes DST; one durable message per supplier/date.
 if local_now::time>='18:00' then
  insert into public.supplier_notification_outbox(supplier_id,event_key,kind,language)
  select a.supplier_id,'manifest:'||a.supplier_id||':'||(local_now::date+1),'manifest',a.language from public.supplier_accounts a
  where a.state='approved' and exists(select 1 from public.supplier_fulfilment_requests r where r.supplier_id=a.supplier_id and r.state='accepted' and (r.departure_at at time zone 'Africa/Cairo')::date=local_now::date+1)
  on conflict(event_key) do nothing;
 end if;
end $$;
create function public.marketplace_claim_notifications() returns setof public.supplier_notification_outbox language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.enabled() then return;end if;
 return query update public.supplier_notification_outbox o set state='sending',attempts=attempts+1,lease_at=now()
 where o.id in(select x.id from public.supplier_notification_outbox x where x.attempts<8 and
  ((x.state in ('pending','failed') and x.available_at<=now()) or (x.state='sending' and x.lease_at<now()-interval '10 minutes'))
  order by x.created_at limit 30 for update skip locked) returning o.*;
end $$;
create function public.marketplace_finish_notification(p_id uuid,p_attempt integer,p_success boolean) returns void language sql security definer set search_path='' as $$
 update public.supplier_notification_outbox set state=case when p_success then 'sent' else 'failed' end,sent_at=case when p_success then now() else null end,
 available_at=now()+interval '1 minute'*power(2,least(attempts,8)),lease_at=null
 where id=p_id and state='sending' and attempts=p_attempt
$$;
do $$ declare t text;begin foreach t in array array['supplier_fulfilment_requests','supplier_notification_outbox'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy "Operations reads fulfilment" on public.%I for select to authenticated using(marketplace_private.staff(''operations''))',t);
end loop;end $$;
revoke all on all functions in schema marketplace_private from public,anon,authenticated;
grant execute on function marketplace_private.member(uuid,text[]),marketplace_private.staff(text) to authenticated;
revoke all on function public.supplier_portal_bookings(uuid),public.supplier_reply_request(uuid,integer,text,text),public.supplier_set_departure(uuid,uuid,date,time,integer,boolean) from public,anon;
grant execute on function public.supplier_portal_bookings(uuid),public.supplier_reply_request(uuid,integer,text,text),public.supplier_set_departure(uuid,uuid,date,time,integer,boolean) to authenticated;
revoke all on function public.marketplace_tick(),public.marketplace_claim_notifications(),public.marketplace_finish_notification(uuid,integer,boolean) from public,anon,authenticated;
grant execute on function public.marketplace_tick(),public.marketplace_claim_notifications(),public.marketplace_finish_notification(uuid,integer,boolean) to service_role;
commit;
