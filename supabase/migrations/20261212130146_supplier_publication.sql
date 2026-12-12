-- PR 5–6: private revisions and atomic publication. NET fields never enter content_items.
begin;
create table public.supplier_trip_revisions (
 id uuid primary key default gen_random_uuid(),supplier_id uuid not null references public.supplier_accounts(supplier_id),
 resource_id uuid not null references public.capacity_resources(id),tour_slug text not null check(tour_slug~'^[a-z0-9-]{3,120}$'),
 state text not null default 'draft' check(state in ('draft','in_review','published','changes_requested')),
 translations jsonb not null default '{}',duration text not null default '',meeting_point text not null default '',
 schedule text not null default '',pickup_zones text[] not null default '{}',weekdays integer[] not null default array[0,1,2,3,4,5,6],
 net_adult numeric(12,2) not null check(net_adult>=0),net_child numeric(12,2) not null check(net_child>=0),
 currency text not null check(currency in ('EUR','USD','EGP','SAR','GBP')),feedback text,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now(),published_at timestamptz,
 check(weekdays<@array[0,1,2,3,4,5,6] and cardinality(weekdays)>0)
);
create table public.supplier_revision_photos (
 id uuid primary key default gen_random_uuid(),revision_id uuid not null references public.supplier_trip_revisions(id),
 private_path text unique not null,public_path text,alt_text text not null default '',created_at timestamptz not null default now()
);
create table public.supplier_capacity_requests (
 id uuid primary key default gen_random_uuid(),resource_id uuid not null references public.capacity_resources(id),
 requested_capacity integer not null check(requested_capacity between 1 and 500),state text not null default 'pending' check(state in ('pending','approved','rejected')),
 reason text,created_at timestamptz not null default now()
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('supplier-draft-photos','supplier-draft-photos',false,10485760,array['image/jpeg','image/png']);
create policy "Supplier reads draft images" on storage.objects for select to authenticated using(bucket_id='supplier-draft-photos'
 and exists(select 1 from public.supplier_revision_photos p join public.supplier_trip_revisions r on r.id=p.revision_id where p.private_path=name and marketplace_private.member(r.supplier_id,array['owner'])));
create function public.supplier_request_capacity(p_supplier uuid,p_resource uuid,p_capacity integer) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return false;end if;
 if not exists(select 1 from public.capacity_resources where id=p_resource and supplier_id=p_supplier) then return false;end if;
 insert into public.supplier_capacity_requests(resource_id,requested_capacity) values(p_resource,p_capacity);return true;
end $$;
revoke all on function public.supplier_request_capacity(uuid,uuid,integer) from public,anon;
grant execute on function public.supplier_request_capacity(uuid,uuid,integer) to authenticated;
create function public.supplier_revisions(p_supplier uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when marketplace_private.member(p_supplier,array['owner']) then jsonb_build_object(
 'revisions',coalesce((select jsonb_agg(to_jsonb(r)) from public.supplier_trip_revisions r where supplier_id=p_supplier),'[]'),
 'resources',coalesce((select jsonb_agg(to_jsonb(c)) from public.capacity_resources c where supplier_id=p_supplier),'[]')) else null end
$$;
create function public.supplier_save_revision(p_supplier uuid,p_id uuid,p_data jsonb,p_submit boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.supplier_trip_revisions; rid uuid:=coalesce(p_id,gen_random_uuid()); cap public.capacity_resources;
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return null; end if;
 select * into cap from public.capacity_resources where id=(p_data->>'resource_id')::uuid and supplier_id=p_supplier for update;
 if not found then raise exception 'Resource not found'; end if;
 if p_submit and (cap.status<>'approved' or cap.approved_capacity is null or not marketplace_private.approved(p_supplier)) then raise exception 'Approved supplier and resource capacity required'; end if;
 if p_id is not null then select * into r from public.supplier_trip_revisions where id=p_id and supplier_id=p_supplier for update;
  if not found or r.state not in ('draft','changes_requested') then raise exception 'Revision cannot be edited'; end if; end if;
 if jsonb_typeof(p_data->'translations')<>'object' then raise exception 'Translations required'; end if;
 if exists(select 1 from public.supplier_listing_resources m join public.capacity_resources c on c.id=m.resource_id where m.tour_slug=p_data->>'tour_slug' and c.supplier_id<>p_supplier) then raise exception 'Trip slug belongs to another supplier'; end if;
 insert into public.supplier_trip_revisions(id,supplier_id,resource_id,tour_slug,translations,duration,meeting_point,schedule,pickup_zones,weekdays,net_adult,net_child,currency,state)
 values(rid,p_supplier,cap.id,p_data->>'tour_slug',p_data->'translations',left(p_data->>'duration',120),left(p_data->>'meeting_point',500),left(p_data->>'schedule',1000),
  array(select jsonb_array_elements_text(coalesce(p_data->'pickup_zones','[]'))),array(select jsonb_array_elements_text(coalesce(p_data->'weekdays','[0,1,2,3,4,5,6]')))::integer[],
  (p_data->>'net_adult')::numeric,(p_data->>'net_child')::numeric,p_data->>'currency',case when p_submit then 'in_review' else 'draft' end)
 on conflict(id) do update set resource_id=excluded.resource_id,translations=excluded.translations,duration=excluded.duration,
 meeting_point=excluded.meeting_point,schedule=excluded.schedule,pickup_zones=excluded.pickup_zones,weekdays=excluded.weekdays,
 net_adult=excluded.net_adult,net_child=excluded.net_child,currency=excluded.currency,state=excluded.state,updated_at=now(),feedback=null;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(p_supplier,auth.uid(),'revision_saved',jsonb_build_object('id',rid,'submitted',p_submit));
 return rid;
end $$;
create function public.marketplace_publish_revision(p_id uuid,p_price numeric,p_child_price numeric,p_photos jsonb) returns text
language plpgsql security definer set search_path='' as $$
declare r public.supplier_trip_revisions;l text;t jsonb;
begin
 if not marketplace_private.staff('content') or not public.admin_has_permission('finance') then raise insufficient_privilege using message='Publication and pricing permissions required'; end if;
 if p_price<=0 or p_child_price<0 or p_price>1000000 or p_child_price>1000000 then raise exception 'Valid selling prices required'; end if;
 select * into r from public.supplier_trip_revisions where id=p_id for update;
 if not found or r.state<>'in_review' or not marketplace_private.approved(r.supplier_id) then raise exception 'Revision unavailable'; end if;
 perform 1 from public.capacity_resources where id=r.resource_id and supplier_id=r.supplier_id and status='approved' and approved_capacity is not null for update;
 if not found then raise exception 'Resource approval required'; end if;
 -- Do not let a supplier replace an unrelated existing catalogue listing.
 if exists(select 1 from public.content_items where content_type='tour' and slug=r.tour_slug)
  and not exists(select 1 from public.supplier_listing_resources m join public.capacity_resources c on c.id=m.resource_id where m.tour_slug=r.tour_slug and c.supplier_id=r.supplier_id) then raise exception 'Existing catalogue slug requires a different supplier slug'; end if;
 foreach l in array array['en','ar','de','ru','pl','zh','it'] loop
  t:=r.translations->l;
  if jsonb_typeof(t)<>'object' or length(btrim(coalesce(t->>'title','')))<3 or length(btrim(coalesce(t->>'description','')))<30
   or length(t->>'title')>200 or length(t->>'description')>10000 or jsonb_typeof(t->'included')<>'array' or jsonb_typeof(t->'notIncluded')<>'array' then raise exception 'All seven translations must be complete and reviewed'; end if;
  if jsonb_array_length(t->'included')>50 or jsonb_array_length(t->'notIncluded')>50 or exists(select 1 from jsonb_array_elements((t->'included')||(t->'notIncluded')) item where jsonb_typeof(item)<>'string' or length(item#>>'{}')>500) then raise exception 'Inclusions and exclusions must be short text items';end if;
 end loop;
 if jsonb_typeof(p_photos)<>'array' or jsonb_array_length(p_photos)<1 then raise exception 'Approved public images required'; end if;
 if exists(select 1 from jsonb_array_elements_text(p_photos) p where p not like '/storage/v1/object/public/%' and p not like 'https://%.supabase.co/storage/v1/object/public/%') then raise exception 'Invalid public image'; end if;
 foreach l in array array['en','ar','de','ru','pl','zh','it'] loop
  t:=r.translations->l;
  insert into public.content_items(content_type,slug,locale,status,listing_status,title,excerpt,featured_image,body,published_at)
  values('tour',r.tour_slug,l,'published','active',t->>'title',t->>'description',p_photos->>0,
   jsonb_build_object('description',t->>'description','included',t->'included','notIncluded',t->'notIncluded',
    'duration',r.duration,'location',r.meeting_point,'itinerary',r.schedule,'operatingWeekdays',r.weekdays,
    'price',p_price::text,'currency',r.currency,'participantPricing',jsonb_build_object('adults',p_price,'youth',p_child_price),
    'image',p_photos->>0,'galleryImages',p_photos),now())
  on conflict(content_type,slug,locale) do update set title=excluded.title,excerpt=excluded.excerpt,body=excluded.body,
    featured_image=excluded.featured_image,status='published',listing_status='active',published_at=now(),updated_at=now();
 end loop;
 -- A new price row is effective only for NEW request snapshots. Previous
 -- accepted request costs are immutable and never recalculated on publication.
 update public.supplier_prices set valid_to=current_date-1 where supplier_id=r.supplier_id and tour_slug=r.tour_slug and valid_to is null and valid_from<current_date;
 insert into public.supplier_prices(supplier_id,tour_slug,adult_cost,youth_cost,currency,valid_from)
 values(r.supplier_id,r.tour_slug,r.net_adult,r.net_child,r.currency,current_date)
 on conflict(supplier_id,tour_slug,valid_from) do update set adult_cost=excluded.adult_cost,youth_cost=excluded.youth_cost,currency=excluded.currency,cost_percent=null,fixed_cost=null;
 insert into public.supplier_listing_resources(tour_slug,resource_id,active) values(r.tour_slug,r.resource_id,true)
 on conflict(tour_slug) do update set resource_id=excluded.resource_id,active=true;
 insert into public.tour_partners(tour_slug,supplier_id,role) values(r.tour_slug,r.supplier_id,'main')
 on conflict(tour_slug) where role='main' do update set supplier_id=excluded.supplier_id;
 update public.supplier_trip_revisions set state='published',published_at=now(),updated_at=now() where id=p_id;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(r.supplier_id,auth.uid(),'revision_published',jsonb_build_object('id',p_id));
 return r.tour_slug;
end $$;
do $$ declare t text; begin foreach t in array array['supplier_trip_revisions','supplier_revision_photos','supplier_capacity_requests'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy "Marketplace staff reads" on public.%I for select to authenticated using(marketplace_private.staff(''suppliers''))',t);
end loop; end $$;
revoke all on function public.supplier_revisions(uuid),public.supplier_save_revision(uuid,uuid,jsonb,boolean),public.marketplace_publish_revision(uuid,numeric,numeric,jsonb) from public,anon;
grant execute on function public.supplier_revisions(uuid),public.supplier_save_revision(uuid,uuid,jsonb,boolean),public.marketplace_publish_revision(uuid,numeric,numeric,jsonb) to authenticated;
commit;
