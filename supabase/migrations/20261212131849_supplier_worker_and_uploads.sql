begin;
create table public.supplier_upload_intents (
 id uuid primary key,supplier_id uuid not null references public.supplier_accounts(supplier_id),user_id uuid not null references auth.users(id),
 kind text not null check(kind in ('document','photo')),revision_id uuid references public.supplier_trip_revisions(id),
 object_path text unique not null,mime_type text not null,size_bytes integer not null check(size_bytes between 1 and 10485760),
 document_type text,expires_on date,created_at timestamptz not null default now(),expires_at timestamptz not null default now()+interval '15 minutes',completed_at timestamptz
);
alter table public.supplier_upload_intents enable row level security;
revoke all on public.supplier_upload_intents from public,anon,authenticated;
grant all on public.supplier_upload_intents to service_role;
create function public.supplier_prepare_upload(p_id uuid,p_supplier uuid,p_kind text,p_revision uuid,p_path text,p_mime text,p_size integer,p_type text,p_expiry date) returns boolean
language plpgsql security definer set search_path='' as $$
declare total integer;
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return false;end if;
 perform 1 from public.supplier_accounts where supplier_id=p_supplier for update;
 if p_kind='document' then
  select count(*) into total from public.supplier_documents where supplier_id=p_supplier;
  if p_expiry is null or p_expiry<(now() at time zone 'Africa/Cairo')::date or not exists(select 1 from public.supplier_document_requirements r join public.supplier_accounts a on a.supplier_type=r.supplier_type where a.supplier_id=p_supplier and r.document_type=p_type) then return false;end if;
 elsif p_kind='photo' then
  if not public.supplier_revision_upload_target(p_supplier,p_revision) then return false;end if;
  select count(*) into total from public.supplier_revision_photos where revision_id=p_revision;
 else return false;end if;
 total:=total+(select count(*) from public.supplier_upload_intents where supplier_id=p_supplier and kind=p_kind and completed_at is null and expires_at>now());
 if total>=20 or p_path not like p_supplier::text||'/'||p_id::text||'.%' or p_mime not in ('application/pdf','image/jpeg','image/png') or (p_kind='photo' and p_mime='application/pdf') then return false;end if;
 insert into public.supplier_upload_intents(id,supplier_id,user_id,kind,revision_id,object_path,mime_type,size_bytes,document_type,expires_on)
 values(p_id,p_supplier,auth.uid(),p_kind,p_revision,p_path,p_mime,p_size,p_type,p_expiry);return true;
end $$;
create function public.supplier_upload_intent(p_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select to_jsonb(i) from public.supplier_upload_intents i where id=p_id and user_id=auth.uid() and expires_at>now() and marketplace_private.member(i.supplier_id,array['owner'])
$$;
create function public.supplier_finish_upload(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare i public.supplier_upload_intents;ok boolean;
begin
 select * into i from public.supplier_upload_intents where id=p_id and user_id=auth.uid() for update;
 if not found or i.expires_at<=now() or not marketplace_private.member(i.supplier_id,array['owner']) then return false;end if;
 if i.completed_at is not null then return true;end if;
 -- Only called by the server after content/size verification; direct session
 -- callers may not complete an intent (see server-only grants below).
 if i.kind='document' then ok:=public.supplier_register_document(i.supplier_id,i.id,i.document_type,i.mime_type,i.size_bytes,i.expires_on,i.object_path);
 else ok:=public.supplier_register_photo(i.supplier_id,i.revision_id,i.id,i.object_path);end if;
 if not ok then return false;end if;
 update public.supplier_upload_intents set completed_at=now() where id=p_id;return true;
end $$;
-- Completion needs verified bytes plus a bound user ID. Service role only;
-- public supplier mutation RPCs cannot register arbitrary unverified objects.
create function public.supplier_complete_verified_upload(p_id uuid,p_user uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare i public.supplier_upload_intents;a public.supplier_accounts;
begin
 select * into i from public.supplier_upload_intents where id=p_id and user_id=p_user for update;
 if not found or i.expires_at<=now() or not marketplace_private.enabled() then return false;end if;
 if not exists(select 1 from public.supplier_users where supplier_id=i.supplier_id and user_id=p_user and active and role='owner') or exists(select 1 from public.supplier_accounts where supplier_id=i.supplier_id and state='suspended') then return false;end if;
 if i.completed_at is not null then return true;end if;
 select * into a from public.supplier_accounts where supplier_id=i.supplier_id for update;
 if i.kind='document' then
  if (select count(*) from public.supplier_documents where supplier_id=i.supplier_id)>=20 then return false;end if;
  insert into public.supplier_documents(id,supplier_id,document_type,object_path,mime_type,size_bytes,expires_on) values(i.id,i.supplier_id,i.document_type,i.object_path,i.mime_type,i.size_bytes,i.expires_on);
  update public.supplier_accounts set state='pending_review',updated_at=now() where supplier_id=i.supplier_id;
 else
  if not exists(select 1 from public.supplier_trip_revisions where id=i.revision_id and supplier_id=i.supplier_id and state in ('draft','changes_requested')) then return false;end if;
  if (select count(*) from public.supplier_revision_photos where revision_id=i.revision_id)>=20 then return false;end if;
  insert into public.supplier_revision_photos(id,revision_id,private_path) values(i.id,i.revision_id,i.object_path);
 end if;
 update public.supplier_upload_intents set completed_at=now() where id=p_id;return true;
end $$;
revoke all on function public.supplier_register_document(uuid,uuid,text,text,integer,date,text),public.supplier_register_photo(uuid,uuid,uuid,text),public.supplier_finish_upload(uuid) from public,anon,authenticated;
revoke all on function public.supplier_prepare_upload(uuid,uuid,text,uuid,text,text,integer,text,date),public.supplier_upload_intent(uuid) from public,anon;
grant execute on function public.supplier_prepare_upload(uuid,uuid,text,uuid,text,text,integer,text,date),public.supplier_upload_intent(uuid) to authenticated;
revoke all on function public.supplier_complete_verified_upload(uuid,uuid) from public,anon,authenticated;
grant execute on function public.supplier_complete_verified_upload(uuid,uuid) to service_role;

-- No guest/private data ever enters a public media record. Draft object reads
-- remain membership-scoped; all writes use server-generated paths.
create function marketplace_private.supplier_storage_read(p_path text,p_bucket text) returns boolean language sql stable security definer set search_path='' as $$
 select case p_bucket when 'supplier-documents' then exists(select 1 from public.supplier_documents d where d.object_path=p_path and marketplace_private.member(d.supplier_id,array['owner']))
 when 'supplier-draft-photos' then exists(select 1 from public.supplier_revision_photos p join public.supplier_trip_revisions r on r.id=p.revision_id where p.private_path=p_path and marketplace_private.member(r.supplier_id,array['owner'])) else false end
$$;
drop policy "Supplier reads own private documents" on storage.objects;
drop policy "Supplier reads draft images" on storage.objects;
create policy "Supplier reads verified private objects" on storage.objects for select to authenticated using(marketplace_private.supplier_storage_read(name,bucket_id));
grant execute on function marketplace_private.supplier_storage_read(text,text) to authenticated;

-- Responding during the booking transaction must not dispatch providers.
-- A five-minute database job services deadlines and a retryable HTTP worker.
create function marketplace_private.dispatch_worker() returns void language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.enabled() or to_regclass('vault.decrypted_secrets') is null or to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return;end if;
 execute $q$select net.http_post(url:='https://dailyredsea.com/api/cron/supplier-marketplace',headers:=jsonb_build_object('Authorization','Bearer '||decrypted_secret,'Content-Type','application/json'),body:='{}'::jsonb,timeout_milliseconds:=10000) from vault.decrypted_secrets where name='supplier_marketplace_worker_secret' limit 1$q$;
end $$;
-- Stored only after separately approved release configuration; secrets are never
-- in SQL files, cron command text, logs or returned results.
create function public.marketplace_configure_worker(p_secret text) returns boolean language plpgsql security definer set search_path='' as $$
declare secret_id uuid;
begin
 if length(p_secret)<32 or to_regclass('vault.secrets') is null then return false;end if;
 execute 'select id from vault.secrets where name=$1' into secret_id using 'supplier_marketplace_worker_secret';
 if secret_id is null then execute 'select vault.create_secret($1,$2)' using p_secret,'supplier_marketplace_worker_secret';
 else execute 'select vault.update_secret($1,$2)' using secret_id,p_secret;end if;return true;
end $$;
do $$ begin
 if exists(select 1 from pg_available_extensions where name='pg_cron') then
  create extension if not exists pg_cron with schema pg_catalog;
  if exists(select 1 from pg_available_extensions where name='pg_net') then create extension if not exists pg_net with schema extensions;end if;
  execute 'select cron.schedule($1,$2,$3)' using 'supplier-marketplace-worker','*/5 * * * *','select public.marketplace_tick();select marketplace_private.dispatch_worker();';
 end if;
end $$;
revoke all on function marketplace_private.dispatch_worker(),public.marketplace_configure_worker(text) from public,anon,authenticated;
grant execute on function public.marketplace_configure_worker(text) to service_role;
create function public.marketplace_runtime_ready() returns boolean language sql stable security definer set search_path='' as $$
 select to_regprocedure('public.supplier_portal_bookings(uuid)') is not null and to_regprocedure('public.supplier_my_accounts()') is not null
 and to_regprocedure('public.marketplace_admin_data()') is not null and to_regclass('public.supplier_upload_intents') is not null
$$;
revoke all on function public.marketplace_runtime_ready() from public,anon;
grant execute on function public.marketplace_runtime_ready() to authenticated,service_role;
create function public.supplier_login_recipient(p_email text) returns boolean language sql stable security definer set search_path='' as $$
 select marketplace_private.enabled() and exists(select 1 from auth.users a join public.supplier_users u on u.user_id=a.id join public.supplier_accounts s using(supplier_id)
 where lower(a.email)=lower(p_email) and u.active and s.state<>'suspended' and not exists(select 1 from public.admin_profiles p where p.id=a.id))
$$;
create function public.supplier_record_verified_phone(p_supplier uuid,p_user uuid,p_phone text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.enabled() or p_phone !~ '^\+[1-9][0-9]{7,14}$' or not exists(select 1 from public.supplier_users u join public.supplier_accounts s using(supplier_id) where u.supplier_id=p_supplier and u.user_id=p_user and u.role='owner' and u.active and s.state<>'suspended') then return false;end if;
 update public.supplier_accounts set phone=p_phone,verified_phone=p_phone,updated_at=now() where supplier_id=p_supplier;
 insert into public.supplier_audit_events(supplier_id,actor,action) values(p_supplier,p_user,'phone_verified');return true;
end $$;
create function public.supplier_pending_invites(p_supplier uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when marketplace_private.member(p_supplier,array['owner']) then coalesce(jsonb_agg(jsonb_build_object('id',i.id,'recipient',i.recipient,'role',i.role,'expires_at',i.expires_at)),'[]') else null end
 from public.supplier_invitations i where supplier_id=p_supplier and redeemed_at is null and revoked_at is null and expires_at>now()
$$;
create function public.supplier_revoke_invite(p_id uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare supplier uuid;
begin
 select supplier_id into supplier from public.supplier_invitations where id=p_id;
 if not found or not marketplace_private.member(supplier,array['owner']) then return false;end if;
 update public.supplier_invitations set revoked_at=now(),code_hash=null where id=p_id and redeemed_at is null;return found;
end $$;
revoke all on function public.supplier_login_recipient(text),public.supplier_record_verified_phone(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.supplier_login_recipient(text),public.supplier_record_verified_phone(uuid,uuid,text) to service_role;
revoke all on function public.supplier_pending_invites(uuid),public.supplier_revoke_invite(uuid) from public,anon;
grant execute on function public.supplier_pending_invites(uuid),public.supplier_revoke_invite(uuid) to authenticated;
create function marketplace_private.guard_booking_confirmation() returns trigger language plpgsql security definer set search_path='' as $$
declare managed boolean;
begin
 select exists(select 1 from public.supplier_listing_resources where tour_slug=new.tour_slug)
 or exists(select 1 from jsonb_array_elements(coalesce(new.pricing_snapshot->'trips','[]')) l join public.supplier_listing_resources m on m.tour_slug=coalesce(l->>'slug',l->>'tour_slug')) into managed;
 if not managed then return new;end if;
 if TG_OP='UPDATE' and (new.tour_slug,new.date,new.start_time,new.guests,new.pricing_snapshot) is distinct from (old.tour_slug,old.date,old.start_time,old.guests,old.pricing_snapshot) and new.status<>'cancelled' then new.status:='new';end if;
 if new.status in ('confirmed','completed') and (TG_OP='INSERT' or exists(select 1 from public.supplier_fulfilment_requests where booking_id=new.id and state not in ('accepted','cancelled'))) then raise exception 'All required supplier legs must accept before confirmation';end if;
 return new;
end $$;
create trigger marketplace_confirmation_guard before insert or update on public.bookings for each row execute function marketplace_private.guard_booking_confirmation();
revoke all on function marketplace_private.guard_booking_confirmation() from public,anon,authenticated;
create function public.supplier_invite_valid(p_hash text) returns boolean language sql stable security definer set search_path='' as $$
 select marketplace_private.enabled() and exists(select 1 from public.supplier_invitations where token_hash=p_hash and revoked_at is null and redeemed_at is null and expires_at>now())
$$;
revoke all on function public.supplier_invite_valid(text) from public;
grant execute on function public.supplier_invite_valid(text) to anon,authenticated;
alter table public.booking_financial_lines add column marketplace_request_id uuid references public.supplier_fulfilment_requests(id);
create function marketplace_private.finance_request_snapshot() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.supplier_fulfilment_requests;
begin
 select * into r from public.supplier_fulfilment_requests where booking_id=new.booking_id and leg_key=(new.line_no-1)::text;
 if found and new.supplier_cost_source not in ('manual_amount','manual_percent') then
  new.supplier_id:=r.supplier_id;new.supplier_cost_source:='assignment';new.supplier_cost:=r.net_cost;
  new.supplier_cost_currency:=r.net_currency::public.finance_currency;new.marketplace_request_id:=r.id;
 end if;return new;
end $$;
-- Alphabetically before booking_financial_lines_before_write, so FX, margins
-- and ledger deltas use the immutable request cost, never a later price list.
create trigger a_marketplace_finance_snapshot before insert or update on public.booking_financial_lines for each row execute function marketplace_private.finance_request_snapshot();
revoke all on function marketplace_private.finance_request_snapshot() from public,anon,authenticated;
-- Refresh initial lines once the same-transaction request snapshot exists.
do $$ declare definition text;begin
 definition:=pg_get_functiondef('marketplace_private.sync_requests(uuid)'::regprocedure);
 definition:=replace(definition,E'\nend ',E'\n if exists(select 1 from public.supplier_fulfilment_requests where booking_id=b.id) then perform public.finance_sync_booking(b.id);end if;\nend ');
 execute definition;
end $$;
alter table public.supplier_fulfilment_requests add column provider_role text not null default 'main',add column providers_materialized boolean not null default false;
alter table public.booking_line_partner_costs add column marketplace_request_id uuid references public.supplier_fulfilment_requests(id);
create function marketplace_private.sync_extra_requests(p_booking uuid) returns void language plpgsql security definer set search_path='' as $$
declare main public.supplier_fulfilment_requests;p record;price public.supplier_prices;r public.supplier_fulfilment_requests;ref text;
begin
 select reference into ref from public.bookings where id=p_booking;
 for main in select * from public.supplier_fulfilment_requests where booking_id=p_booking and leg_key~'^[0-9]+$' and state<>'cancelled' order by leg_key for update loop
  if not main.providers_materialized then
   for p in select tp.supplier_id,tp.role from public.tour_partners tp where tp.tour_slug=main.tour_slug and tp.role<>'main' and tp.supplier_id<>main.supplier_id order by tp.supplier_id loop
    if not marketplace_private.approved(p.supplier_id) then raise exception 'All required providers must be approved';end if;
    select * into price from public.supplier_prices where supplier_id=p.supplier_id and tour_slug=main.tour_slug
     and (valid_from is null or valid_from<=current_date) and (valid_to is null or valid_to>=current_date) order by valid_from desc nulls last,created_at desc limit 1;
    if not found or price.cost_percent is not null then raise exception 'Approved NET price required for every provider leg';end if;
    insert into public.supplier_fulfilment_requests(booking_id,supplier_id,departure_id,leg_key,tour_slug,adults,children,deadline,departure_at,net_cost,net_currency,provider_role)
    values(p_booking,p.supplier_id,main.departure_id,main.leg_key||':'||p.supplier_id,main.tour_slug,main.adults,main.children,main.deadline,main.departure_at,
     main.adults*price.adult_cost+main.children*coalesce(price.youth_cost,price.adult_cost)+coalesce(price.fixed_cost,0),price.currency,p.role) returning * into r;
    insert into public.supplier_notification_outbox(supplier_id,event_key,kind,reference,request_id,language)
     select p.supplier_id,'request:'||r.id||':1','request',ref,r.id,a.language from public.supplier_accounts a where supplier_id=p.supplier_id on conflict(event_key) do nothing;
   end loop;
   update public.supplier_fulfilment_requests set providers_materialized=true where id=main.id;
  else
   for r in select * from public.supplier_fulfilment_requests where booking_id=p_booking and leg_key like main.leg_key||':%' order by id for update loop
    if (r.departure_id,r.adults,r.children) is distinct from (main.departure_id,main.adults,main.children) or r.state='cancelled' then
     update public.supplier_fulfilment_requests set departure_id=main.departure_id,adults=main.adults,children=main.children,deadline=main.deadline,departure_at=main.departure_at,state='pending',reply=null,responded_at=null,version=version+1 where id=r.id;
     insert into public.supplier_notification_outbox(supplier_id,event_key,kind,reference,request_id,language)
      select r.supplier_id,'request:'||r.id||':'||(r.version+1),'request',ref,r.id,a.language from public.supplier_accounts a where supplier_id=r.supplier_id on conflict(event_key) do nothing;
    end if;
   end loop;
  end if;
 end loop;
end $$;
create function marketplace_private.extra_finance_snapshot() returns trigger language plpgsql security definer set search_path='' as $$
declare r public.supplier_fulfilment_requests;line integer;
begin
 if not new.from_trip_setup then return new;end if;
 select line_no into line from public.booking_financial_lines where id=new.line_id;
 select * into r from public.supplier_fulfilment_requests where booking_id=new.booking_id and supplier_id=new.supplier_id and leg_key=(line-1)::text||':'||new.supplier_id;
 if found then
  if new.cost_source<>'manual' then new.cost:=r.net_cost;new.currency:=r.net_currency::public.finance_currency;end if;
  new.marketplace_request_id:=r.id;new.role:=r.provider_role;
  if TG_OP='UPDATE' and new.status='removed' and new.removed_reason='Removed from the trip setup' then return old;end if;
 elsif exists(select 1 from public.supplier_fulfilment_requests where booking_id=new.booking_id and leg_key=(line-1)::text and providers_materialized) then
  if TG_OP='INSERT' then return null;end if;
 end if;return new;
end $$;
create trigger a_marketplace_extra_finance_snapshot before insert or update on public.booking_line_partner_costs for each row execute function marketplace_private.extra_finance_snapshot();
do $$ declare definition text;begin
 definition:=pg_get_functiondef('marketplace_private.sync_requests(uuid)'::regprocedure);
 definition:=replace(definition,'perform public.finance_sync_booking(b.id);','perform marketplace_private.sync_extra_requests(b.id); perform public.finance_sync_booking(b.id); perform public.finance_apply_tour_partners(b.id); update public.booking_line_partner_costs partner_cost set cost=snapshot.net_cost,currency=snapshot.net_currency::public.finance_currency from public.supplier_fulfilment_requests snapshot,public.booking_financial_lines finance_line where partner_cost.booking_id=b.id and partner_cost.line_id=finance_line.id and snapshot.booking_id=b.id and snapshot.leg_key=(finance_line.line_no-1)::text||'':''||partner_cost.supplier_id and partner_cost.from_trip_setup and partner_cost.cost_source<>''manual'';');
 execute definition;
 definition:=pg_get_functiondef('marketplace_private.request_view(uuid)'::regprocedure);
 definition:=replace(definition,'coalesce(ci.title,r.tour_slug)','coalesce(ci.title,r.tour_slug)||case when r.provider_role=''main'' then '''' else '' (''||r.provider_role||'')'' end');
 execute definition;
end $$;
revoke all on function marketplace_private.sync_extra_requests(uuid),marketplace_private.extra_finance_snapshot() from public,anon,authenticated;

-- Mutations are only through the scoped RPCs, never direct REST writes to counters or approvals.
revoke insert,update,delete on public.capacity_resources,public.departures,public.supplier_listing_resources,public.booking_capacity_reservations from authenticated;
create function public.marketplace_document_rule(p_type text,p_document text,p_label_en text,p_label_ar text,p_required boolean) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_approve') or p_type not in ('boat','vehicle','diving','activities') or p_document !~ '^[a-z0-9_]{2,60}$' or length(btrim(coalesce(p_label_en,''))) not between 2 and 120 or length(btrim(coalesce(p_label_ar,''))) not between 2 and 120 or p_required is null then return false;end if;
 insert into public.supplier_document_requirements(supplier_type,document_type,label_en,label_ar,required) values(p_type,p_document,p_label_en,p_label_ar,p_required)
 on conflict(supplier_type,document_type) do update set label_en=excluded.label_en,label_ar=excluded.label_ar,required=excluded.required;return true;
end $$;
create function public.marketplace_document_grace(p_supplier uuid,p_days integer) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_approve') or p_days is null or p_days not between 0 and 30 then return false;end if;
 update public.supplier_accounts set grace_days=p_days where supplier_id=p_supplier;return found;
end $$;
create function marketplace_private.guard_marketplace_net_price() returns trigger language plpgsql security definer set search_path='' as $$
declare slug text:=case when TG_OP='DELETE' then old.tour_slug else new.tour_slug end;
begin
 if current_setting('role',true)='authenticated' and exists(select 1 from public.supplier_listing_resources where tour_slug=slug)
  and not public.admin_has_permission('marketplace_pricing') then
  if TG_OP='DELETE' or not public.admin_has_permission('marketplace_publish') then raise insufficient_privilege using message='Marketplace pricing permission required';end if;
  if TG_OP='UPDATE' and (new.adult_cost,new.youth_cost,new.fixed_cost,new.cost_percent,new.currency) is not distinct from (old.adult_cost,old.youth_cost,old.fixed_cost,old.cost_percent,old.currency) and exists(select 1 from public.supplier_trip_revisions r where r.state='in_review' and r.pricing_approved_by is not null and r.supplier_id=new.supplier_id and r.tour_slug=new.tour_slug) then return new;end if;
  if not exists(select 1 from public.supplier_trip_revisions r where r.state='in_review' and r.pricing_approved_by is not null and r.supplier_id=new.supplier_id and r.tour_slug=new.tour_slug and r.net_adult=new.adult_cost and r.net_child=new.youth_cost and r.currency=new.currency) then raise insufficient_privilege using message='Approved revision NET price required';end if;
 end if;
 if TG_OP='DELETE' then return old;end if;return new;
end $$;
create trigger marketplace_net_price_guard before insert or update or delete on public.supplier_prices for each row execute function marketplace_private.guard_marketplace_net_price();
revoke all on function marketplace_private.guard_marketplace_net_price() from public,anon,authenticated;
revoke all on function public.marketplace_document_rule(text,text,text,text,boolean),public.marketplace_document_grace(uuid,integer) from public,anon;
grant execute on function public.marketplace_document_rule(text,text,text,text,boolean),public.marketplace_document_grace(uuid,integer) to authenticated;

create function public.supplier_departures(p_supplier uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when marketplace_private.member(p_supplier,array['owner','staff']) and marketplace_private.approved(p_supplier) then
 coalesce((select jsonb_agg(to_jsonb(slots)) from (select d.id,d.resource_id,c.name as resource_name,d.service_date,d.start_time,d.capacity,d.reserved,d.blocked
 from public.departures d join public.capacity_resources c on c.id=d.resource_id where c.supplier_id=p_supplier and d.service_date>=(now() at time zone 'Africa/Cairo')::date order by d.service_date,d.start_time limit 200) slots),'[]') else null end
$$;
revoke all on function public.supplier_departures(uuid) from public,anon;
grant execute on function public.supplier_departures(uuid) to authenticated;

commit;
