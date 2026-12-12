begin;

insert into public.site_settings(key,value,category,public,description)
values ('marketplace_enabled','false'::jsonb,'operations',false,'Supplier features remain disabled until the marketplace pilot is approved.')
on conflict (key) do update set value='false'::jsonb,public=false;

alter table public.bookings add column ops_note_for_supplier text
  check (ops_note_for_supplier is null or length(ops_note_for_supplier) <= 1000);

-- Only ops may write the deliberately supplier-visible note. General booking
-- editors cannot write it through REST, even on databases with table-wide grants.
create function public.guard_supplier_ops_note() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if ((TG_OP='INSERT' and new.ops_note_for_supplier is not null) or (TG_OP='UPDATE' and new.ops_note_for_supplier is distinct from old.ops_note_for_supplier))
     and current_setting('role',true) = 'authenticated'
     and not public.admin_has_permission('operations') then
    raise insufficient_privilege using message='Operations permission required';
  end if;
  return new;
end $$;
create trigger guard_supplier_ops_note before insert or update on public.bookings
for each row execute function public.guard_supplier_ops_note();
revoke all on function public.guard_supplier_ops_note() from public,anon,authenticated;

-- ONE masking function. Free-text requirements, pricing snapshots, transfer
-- details, guest contact fields and internal notes are never copied.
create function public.mask_supplier_booking(b jsonb) returns jsonb
language sql immutable set search_path='' as $$
  with names as (
    select regexp_split_to_array(btrim(coalesce(b->>'customer_name','')), '\s+') as parts
  )
  select jsonb_build_object(
    'version',2,
    'reference',b->>'reference',
    'guestName',case
      when cardinality(parts)>1 and parts[1] ~ '^[[:alpha:]][[:alpha:]''’-]{0,39}$'
        and parts[cardinality(parts)] ~ '^[[:alpha:]][[:alpha:]''’-]{0,59}$'
        then parts[1] || ' ' || upper(left(parts[cardinality(parts)],1)) || '.'
      else 'Guest' end,
    'adults',case when coalesce((b->>'adults')::integer,0)+coalesce((b->>'youth')::integer,0)+coalesce((b->>'infants')::integer,0)=0 then coalesce((b->>'guests')::integer,0) else coalesce((b->>'adults')::integer,0) end,
    'children',coalesce((b->>'youth')::integer,0)+coalesce((b->>'infants')::integer,0),
    'pickup',b->>'pickup_hotel',
    'zone',b->>'pickup_zone',
    'pickupTime',b->>'pickup_time',
    'specialNeeds',jsonb_build_object(
      'nonSwimmers',case when jsonb_typeof(b->'guest_requirements'->'nonSwimmers')='number'
        and (b->'guest_requirements'->>'nonSwimmers')::numeric between 0 and 50
        then (b->'guest_requirements'->>'nonSwimmers')::integer else 0 end,
      'certification',case when b->'guest_requirements'->>'certification' in ('none','open_water','advanced','rescue','divemaster_plus')
        then b->'guest_requirements'->>'certification' else null end,
      'medicalAssistance',length(coalesce(b->'guest_requirements'->>'medical',''))>0,
      'dietaryAssistance',length(coalesce(b->'guest_requirements'->>'dietary',''))>0),
    'trip',coalesce(b->>'safe_trip','Trip'),
    'date',b->>'date',
    'status',b->>'status',
    'ops_note_for_supplier',b->>'ops_note_for_supplier')
  from names;
$$;
revoke all on function public.mask_supplier_booking(jsonb) from public,anon,authenticated;
grant execute on function public.mask_supplier_booking(jsonb) to service_role;

-- Server-only loader: canonical hotel names and catalogue trip names prevent
-- guest-controlled hotel/trip text from becoming a contact-data side channel.
create function public.supplier_booking_view(p_booking_id uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
  select public.mask_supplier_booking(to_jsonb(b) || jsonb_build_object(
    'pickup_hotel',h.name,'pickup_zone',z.name,
    'pickup_time',coalesce(
      (select to_char(a.pickup_time at time zone 'Africa/Cairo','HH24:MI') from public.booking_assignments a
       where a.booking_id=b.id and a.status <> 'cancelled' and a.pickup_time is not null order by a.pickup_time limit 1),
      left(zt.pickup_time::text,5)),
    'safe_trip',coalesce(c.title,case when b.tour_slug ~ '^[a-z0-9-]{1,160}$' then initcap(replace(b.tour_slug,'-',' ')) else 'Trip' end)))
  from public.bookings b
  left join lateral (select x.* from public.hotels x where x.active and
    (x.normalized_name=lower(btrim(regexp_replace(coalesce(b.hotel,''),'\s+',' ','g')))
      or lower(btrim(b.hotel))=lower(x.name)
      or exists (select 1 from unnest(x.aliases) alias where lower(btrim(alias))=lower(btrim(b.hotel)))) order by x.id limit 1) h on true
  left join public.pickup_zones z on z.id=h.zone_id
  left join public.zone_pickup_times zt on zt.zone_id=z.id and zt.tour_slug=b.tour_slug
  left join public.content_items c on c.content_type='tour' and c.locale='en' and c.slug=b.tour_slug
  where b.id=p_booking_id
    and coalesce(b.tour_slug,'') <> 'multi-trip'
    and case when jsonb_typeof(b.pricing_snapshot->'trips')='array' then jsonb_array_length(b.pricing_snapshot->'trips') <= 1 else true end;
$$;
revoke all on function public.supplier_booking_view(uuid) from public,anon,authenticated;
grant execute on function public.supplier_booking_view(uuid) to service_role;

create table public.supplier_request_private_details (
  request_id uuid primary key references public.supplier_booking_requests(id) on delete cascade,
  raw_details jsonb not null,
  raw_request jsonb not null,
  archived_at timestamptz not null default now()
);
alter table public.supplier_request_private_details enable row level security;
revoke all on public.supplier_request_private_details from public,anon,authenticated;
grant select on public.supplier_request_private_details to authenticated;
create policy "Admins read original supplier snapshots" on public.supplier_request_private_details
  for select to authenticated using (exists(select 1 from public.admin_profiles p where p.id=auth.uid() and p.active and p.role='owner'));
grant select,insert on public.supplier_request_private_details to service_role;
insert into public.supplier_request_private_details(request_id,raw_details,raw_request)
select id,details,to_jsonb(r) from public.supplier_booking_requests r;
update public.supplier_booking_requests r set details=coalesce(public.supplier_booking_view(r.booking_id), public.mask_supplier_booking(jsonb_build_object('reference','Unavailable','status','cancelled'))),
  status='cancelled',admin_note=null,supplier_note=null,responded_by=null,
  amount_due=null,amount_due_currency=null,payment_status='none',payment_amount=null,payment_currency=null,
  payment_method=null,payment_reference=null,payment_note=null,payment_sent_at=null,payment_confirmed_at=null,updated_at=now();
-- Preserve the original above; never restore it into a supplier-readable field.

create table public.supplier_share_tokens (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.supplier_booking_requests(id) on delete cascade,
  token_hash text unique not null check (token_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  check (expires_at>created_at and expires_at<=created_at+interval '72 hours')
);
alter table public.supplier_share_tokens enable row level security;
revoke all on public.supplier_share_tokens from public,anon,authenticated;
grant select,insert,update on public.supplier_share_tokens to service_role;
create index supplier_share_tokens_request_idx on public.supplier_share_tokens(request_id);

-- Accessed only by server code after checking the feature flag. Raw snapshots,
-- notes, supplier identity and payment fields can never leave this RPC.
create function public.read_supplier_share(p_token_hash text) returns jsonb
language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('id',r.id,'status',r.status,'updated_at',r.updated_at,
    'details',r.details || jsonb_build_object('status',r.status))
  from public.supplier_share_tokens t join public.supplier_booking_requests r on r.id=t.request_id
  where t.token_hash=p_token_hash and t.revoked_at is null and t.expires_at>now()
    and r.status <> 'cancelled' and public.supplier_booking_view(r.booking_id) is not null
    and exists(select 1 from public.site_settings where key='marketplace_enabled' and value='true'::jsonb);
$$;
revoke all on function public.read_supplier_share(text) from public,anon,authenticated;
grant execute on function public.read_supplier_share(text) to service_role;

-- Safe writes keep snapshots masked even when a service-role caller supplies a
-- legacy details object. Archive data is never consulted by supplier paths.
create function public.enforce_supplier_request_mask() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if TG_OP='INSERT' or new.details is distinct from old.details or new.booking_id is distinct from old.booking_id then
    new.details := public.supplier_booking_view(new.booking_id);
  end if;
  return new;
end $$;
create trigger enforce_supplier_request_mask before insert or update on public.supplier_booking_requests
for each row execute function public.enforce_supplier_request_mask();
revoke all on function public.enforce_supplier_request_mask() from public,anon,authenticated;

create function public.respond_supplier_share(p_token_hash text,p_version timestamptz,p_action text,p_note text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare r public.supplier_booking_requests;
begin
  if not exists(select 1 from public.site_settings where key='marketplace_enabled' and value='true'::jsonb) then return false; end if;
  select q.* into r from public.supplier_share_tokens t join public.supplier_booking_requests q on q.id=t.request_id
    where t.token_hash=p_token_hash and t.revoked_at is null and t.expires_at>now() for update of t,q;
  if not found or r.status in ('cancelled','declined') or r.updated_at<>p_version then return false; end if;
  if public.supplier_booking_view(r.booking_id) is null then return false; end if;
  if p_action not in ('confirm','decline','change') or length(coalesce(p_note,''))>1000 then return false; end if;
  if p_action in ('decline','change') and length(btrim(coalesce(p_note,'')))<3 then return false; end if;
  update public.supplier_booking_requests set status=case p_action when 'confirm' then 'confirmed' when 'decline' then 'declined' else 'change_requested' end,
    responded_at=now(),responded_by='Supplier share link',supplier_note=p_note,updated_at=now() where id=r.id;
  insert into public.supplier_booking_request_events(request_id,event_type,actor,note)
    values(r.id,case p_action when 'confirm' then 'confirmed' when 'decline' then 'declined' else 'change_requested' end,'Supplier share link',p_note);
  return true;
end $$;
revoke all on function public.respond_supplier_share(text,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.respond_supplier_share(text,timestamptz,text,text) to service_role;

-- The rollout switch is a security control, never a normal manager setting.
create function public.guard_marketplace_setting() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (coalesce(new.key,old.key)='marketplace_enabled' or old.key='marketplace_enabled')
    and current_setting('role',true)='authenticated'
    and not exists(select 1 from public.admin_profiles where id=auth.uid() and active and role='owner') then
    raise insufficient_privilege using message='Owner permission required for marketplace rollout';
  end if;
  if TG_OP='DELETE' then return old; end if;
  return new;
end $$;
create trigger guard_marketplace_setting before insert or update or delete on public.site_settings
for each row execute function public.guard_marketplace_setting();
revoke all on function public.guard_marketplace_setting() from public,anon,authenticated;

commit;
