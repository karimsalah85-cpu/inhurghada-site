-- Suppliers list trips without waiting for the office to set up their boat,
-- and write their trip in English or Arabic only: the office fills in the
-- other languages before publication. Selling, prices and publication stay
-- behind staff permissions exactly as before.
begin;

-- A supplier adds their own boat or vehicle. It stays pending (not sellable)
-- until operations approves it; the capacity is what the supplier asks for.
create function public.supplier_add_resource(p_supplier uuid,p_name text,p_kind text,p_capacity integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return null;end if;
 if p_kind not in ('boat','vehicle') or length(btrim(coalesce(p_name,''))) not between 1 and 160 or p_capacity is null or p_capacity not between 1 and 500 then return null;end if;
 if (select count(*) from public.capacity_resources where supplier_id=p_supplier and status='pending')>=10 then return null;end if;
 insert into public.capacity_resources(supplier_id,name,kind,approved_capacity,status) values(p_supplier,btrim(p_name),p_kind,p_capacity,'pending') returning id into result;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(p_supplier,auth.uid(),'resource_added',jsonb_build_object('id',result,'capacity',p_capacity));
 return result;
end $$;
revoke all on function public.supplier_add_resource(uuid,text,text,integer) from public,anon;
grant execute on function public.supplier_add_resource(uuid,text,text,integer) to authenticated;

-- Same as before, except a trip may be submitted while its boat still awaits
-- approval: operations approves both together. Publication still requires an
-- approved resource with capacity (marketplace_publish_revision is unchanged).
create or replace function public.supplier_save_revision(p_supplier uuid,p_id uuid,p_data jsonb,p_submit boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare r public.supplier_trip_revisions; rid uuid:=coalesce(p_id,gen_random_uuid()); cap public.capacity_resources;
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return null; end if;
 select * into cap from public.capacity_resources where id=(p_data->>'resource_id')::uuid and supplier_id=p_supplier for update;
 if not found then raise exception 'Resource not found'; end if;
 if p_submit and (cap.status not in ('approved','pending') or not marketplace_private.approved(p_supplier)) then raise exception 'Approved supplier and an active boat or vehicle required'; end if;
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

-- Content staff complete the languages a supplier did not write, before publishing.
create function public.marketplace_revision_translations(p_id uuid,p_translations jsonb) returns boolean
language plpgsql security definer set search_path='' as $$
declare l text;t jsonb;merged jsonb;
begin
 if not marketplace_private.staff('content') or jsonb_typeof(p_translations)<>'object' then return false;end if;
 select translations into merged from public.supplier_trip_revisions where id=p_id and state='in_review' for update;
 if not found then return false;end if;
 for l,t in select key,value from jsonb_each(p_translations) loop
  if l not in ('en','ar','de','ru','pl','zh','it') or jsonb_typeof(t)<>'object' or jsonb_typeof(t->'included')<>'array' or jsonb_typeof(t->'notIncluded')<>'array'
   or length(coalesce(t->>'title',''))>200 or length(coalesce(t->>'description',''))>10000 then return false;end if;
  merged:=coalesce(merged,'{}'::jsonb)||jsonb_build_object(l,jsonb_build_object('title',btrim(coalesce(t->>'title','')),'description',btrim(coalesce(t->>'description','')),'included',t->'included','notIncluded',t->'notIncluded'));
 end loop;
 update public.supplier_trip_revisions set translations=merged,updated_at=now() where id=p_id;
 return true;
end $$;
revoke all on function public.marketplace_revision_translations(uuid,jsonb) from public,anon;
grant execute on function public.marketplace_revision_translations(uuid,jsonb) to authenticated;
commit;
