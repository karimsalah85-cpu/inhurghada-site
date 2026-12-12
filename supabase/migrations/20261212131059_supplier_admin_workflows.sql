begin;
alter table public.supplier_trip_revisions add column selling_price numeric(12,2),add column selling_child_price numeric(12,2),add column pricing_approved_by uuid references auth.users(id);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('supplier-published-media','supplier-published-media',true,10485760,array['image/jpeg','image/png']);
create function public.marketplace_price_revision(p_id uuid,p_price numeric,p_child_price numeric) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_pricing') or p_price is null or p_child_price is null or p_price<=0 or p_child_price<0 or p_price>1000000 or p_child_price>1000000 then return false;end if;
 update public.supplier_trip_revisions set selling_price=p_price,selling_child_price=p_child_price,pricing_approved_by=auth.uid() where id=p_id and state='in_review';return found;
end $$;
revoke all on function public.marketplace_price_revision(uuid,numeric,numeric) from public,anon;
grant execute on function public.marketplace_price_revision(uuid,numeric,numeric) to authenticated;

alter table public.admin_role_permissions drop constraint if exists admin_role_permissions_permission_check;
alter table public.admin_role_permissions add constraint admin_role_permissions_permission_check check(permission in (
 'view_bookings','edit_bookings','view_expenses','edit_expenses','view_suppliers','edit_suppliers','view_analytics','view_reports','manage_operations','manage_content','manage_settings','manage_users',
 'view_finance','manage_finance','marketplace_approve','marketplace_publish','marketplace_pricing','marketplace_ops'));
insert into public.admin_role_permissions(role,permission,allowed)
 select role,permission,role='owner' or (role='manager' and permission in ('marketplace_approve','marketplace_publish','marketplace_ops'))
 or (role='finance' and permission='marketplace_pricing') or (role='operations' and permission='marketplace_ops')
 from unnest(array['owner','manager','finance','operations','sales','content_editor']) role
 cross join unnest(array['marketplace_approve','marketplace_publish','marketplace_pricing','marketplace_ops']) permission on conflict do nothing;
create function public.marketplace_permissions() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('approve',public.admin_has_permission('marketplace_approve'),'publish',public.admin_has_permission('marketplace_publish'),
 'pricing',public.admin_has_permission('marketplace_pricing'),'ops',public.admin_has_permission('marketplace_ops'))
$$;
-- Replace broad permissions in the earlier RPCs with explicit review/publication/pricing permissions.
do $$ declare definition text;begin
 definition:=pg_get_functiondef('public.marketplace_review_account(uuid,text,text)'::regprocedure);
 execute replace(definition,'marketplace_private.staff(''suppliers'')','marketplace_private.staff(''marketplace_approve'')');
 definition:=pg_get_functiondef('public.marketplace_publish_revision(uuid,numeric,numeric,jsonb)'::regprocedure);
 definition:=replace(definition,'marketplace_private.staff(''content'')','marketplace_private.staff(''marketplace_publish'')');
 definition:=replace(definition,' or not public.admin_has_permission(''finance'')','');
 definition:=replace(definition,'if p_price<=0','if not exists(select 1 from public.supplier_trip_revisions where id=p_id and pricing_approved_by is not null and selling_price=p_price and selling_child_price=p_child_price) then raise exception ''Approved selling prices required'';end if; if p_price<=0');
 execute definition;
end $$;
create function public.marketplace_admin_data() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not marketplace_private.enabled() or not (public.admin_has_permission('marketplace_approve') or public.admin_has_permission('marketplace_publish') or public.admin_has_permission('marketplace_pricing') or public.admin_has_permission('marketplace_ops')) then return null;end if;
 return jsonb_build_object('permissions',public.marketplace_permissions(),
 'accounts',coalesce((select jsonb_agg(to_jsonb(a)) from public.supplier_accounts a),'[]'),
 'suppliers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name)) from public.suppliers s),'[]'),
 'documents',case when public.admin_has_permission('marketplace_approve') then coalesce((select jsonb_agg(to_jsonb(d)) from public.supplier_documents d),'[]') else '[]'::jsonb end,
 'resources',coalesce((select jsonb_agg(to_jsonb(c)) from public.capacity_resources c),'[]'),
 'requirements',coalesce((select jsonb_agg(to_jsonb(r)) from public.supplier_document_requirements r),'[]'),
 'capacity_requests',coalesce((select jsonb_agg(to_jsonb(c)) from public.supplier_capacity_requests c where state='pending'),'[]'),
 'revisions',case when public.admin_has_permission('marketplace_publish') or public.admin_has_permission('marketplace_pricing') then coalesce((select jsonb_agg(to_jsonb(r)) from public.supplier_trip_revisions r where state in ('in_review','changes_requested')),'[]') else '[]'::jsonb end,
 'requests',case when public.admin_has_permission('marketplace_ops') then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'reference',b.reference,'supplier_id',r.supplier_id,'state',r.state,'version',r.version,'ops_note',r.ops_note)) from public.supplier_fulfilment_requests r join public.bookings b on b.id=r.booking_id where r.departure_at>=now() and r.state<>'cancelled'),'[]') else '[]'::jsonb end,
 'unresolved',case when public.admin_has_permission('marketplace_ops') then coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'booking_id',r.booking_id,'reference',b.reference,'supplier_id',r.supplier_id,'state',r.state,'deadline',r.deadline,'reply',r.reply,'version',r.version)) from public.supplier_fulfilment_requests r join public.bookings b on b.id=r.booking_id where b.supplier_fulfilment_state='awaiting_ops_resolution' and r.state in ('declined','timed_out')),'[]') else '[]'::jsonb end);
end $$;
create function public.marketplace_bootstrap_supplier(p_supplier uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_approve') then return false;end if;
 insert into public.supplier_accounts(supplier_id) values(p_supplier) on conflict do nothing;return true;
end $$;
create function public.marketplace_review_document(p_id uuid,p_state text,p_reason text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_approve') then return false;end if;
 if p_state not in ('approved','rejected') or (p_state='rejected' and length(btrim(coalesce(p_reason,'')))<3) then return false;end if;
 update public.supplier_documents set state=p_state,feedback=nullif(btrim(p_reason),'') where id=p_id;
 return found;
end $$;
create function public.marketplace_save_resource(p_id uuid,p_supplier uuid,p_name text,p_kind text,p_capacity integer,p_status text) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if not marketplace_private.staff('marketplace_approve') then return null;end if;
 if p_status not in ('pending','approved','suspended') then return null;end if;
 if p_id is not null and exists(select 1 from public.departures where resource_id=p_id and (reserved>p_capacity or (reserved>0 and p_capacity is null))) then raise exception 'Capacity cannot be reduced below reservations';end if;
 insert into public.capacity_resources(id,supplier_id,name,kind,approved_capacity,status) values(coalesce(p_id,gen_random_uuid()),p_supplier,p_name,p_kind,p_capacity,p_status)
 on conflict(id) do update set name=excluded.name,approved_capacity=excluded.approved_capacity,status=excluded.status returning id into result;
 update public.departures set capacity=case when p_capacity is null then null else least(capacity,p_capacity) end where resource_id=result;
 return result;
end $$;
create function public.marketplace_review_capacity(p_id uuid,p_approve boolean,p_reason text) returns boolean language plpgsql security definer set search_path='' as $$
declare r public.supplier_capacity_requests;
begin
 if not marketplace_private.staff('marketplace_approve') then return false;end if;
 select * into r from public.supplier_capacity_requests where id=p_id and state='pending' for update;
 if not found or p_approve is null or (not p_approve and length(btrim(coalesce(p_reason,'')))<3) then return false;end if;
 if p_approve then update public.capacity_resources set approved_capacity=greatest(approved_capacity,r.requested_capacity) where id=r.resource_id;end if;
 update public.supplier_capacity_requests set state=case when p_approve then 'approved' else 'rejected' end,reason=p_reason where id=p_id;return true;
end $$;
create function public.marketplace_revision_feedback(p_id uuid,p_reason text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_publish') or length(btrim(coalesce(p_reason,'')))<3 then return false;end if;
 update public.supplier_trip_revisions set state='changes_requested',feedback=p_reason,updated_at=now() where id=p_id and state='in_review';return found;
end $$;
create function public.marketplace_resolve_request(p_id uuid,p_version integer,p_reason text) returns boolean language plpgsql security definer set search_path='' as $$
declare r public.supplier_fulfilment_requests;b public.bookings;
begin
 if not marketplace_private.staff('marketplace_ops') or length(btrim(coalesce(p_reason,'')))<3 then return false;end if;
 select q.* into b from public.bookings q join public.supplier_fulfilment_requests f on f.booking_id=q.id where f.id=p_id for update of q;
 select * into r from public.supplier_fulfilment_requests where id=p_id for update;
 if not found or r.version<>p_version or r.state not in ('declined','timed_out') then return false;end if;
 -- Ops records a manual arrangement with THIS provider; no guest cancellation or NET repricing.
 update public.supplier_fulfilment_requests set state='accepted',reply=p_reason,version=version+1,responded_at=now() where id=p_id;
 if not exists(select 1 from public.supplier_fulfilment_requests where booking_id=b.id and state not in ('accepted','cancelled')) then
  update public.bookings set supplier_fulfilment_state='confirmed',status='confirmed' where id=b.id;
 end if;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(r.supplier_id,auth.uid(),'ops_resolution',jsonb_build_object('id',p_id,'reason',p_reason));return true;
end $$;
-- Public GET checks use this small RPC, without revealing NET or supplier identities.
create function public.marketplace_public_availability(p_slug text,p_date date,p_time time default '00:00') returns jsonb language sql stable security definer set search_path='' as $$
 select case when not marketplace_private.enabled() or not m.active or not marketplace_private.departure_sellable(c.id) then jsonb_build_object('sellable',false,'remaining',0)
 else jsonb_build_object('sellable',not coalesce(d.blocked,false) and coalesce(d.capacity,c.approved_capacity) is not null,
 'remaining',greatest(0,coalesce(d.capacity,c.approved_capacity,0)-coalesce(d.reserved,0))) end
 from public.supplier_listing_resources m join public.capacity_resources c on c.id=m.resource_id
 left join public.departures d on d.resource_id=c.id and d.service_date=p_date and d.start_time=coalesce(p_time,'00:00') where m.tour_slug=p_slug
$$;
revoke all on function public.marketplace_public_availability(text,date,time) from public;
grant execute on function public.marketplace_public_availability(text,date,time) to anon,authenticated,service_role;
revoke all on function public.marketplace_permissions(),public.marketplace_admin_data(),public.marketplace_bootstrap_supplier(uuid),public.marketplace_review_document(uuid,text,text),public.marketplace_save_resource(uuid,uuid,text,text,integer,text),public.marketplace_review_capacity(uuid,boolean,text),public.marketplace_revision_feedback(uuid,text),public.marketplace_resolve_request(uuid,integer,text) from public,anon;
grant execute on function public.marketplace_permissions(),public.marketplace_admin_data(),public.marketplace_bootstrap_supplier(uuid),public.marketplace_review_document(uuid,text,text),public.marketplace_save_resource(uuid,uuid,text,text,integer,text),public.marketplace_review_capacity(uuid,boolean,text),public.marketplace_revision_feedback(uuid,text),public.marketplace_resolve_request(uuid,integer,text) to authenticated;
create function public.supplier_revision_upload_target(p_supplier uuid,p_revision uuid) returns boolean language sql stable security definer set search_path='' as $$
 select marketplace_private.member(p_supplier,array['owner']) and exists(select 1 from public.supplier_trip_revisions where id=p_revision and supplier_id=p_supplier and state in ('draft','changes_requested'))
$$;
create function public.supplier_register_photo(p_supplier uuid,p_revision uuid,p_id uuid,p_path text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not public.supplier_revision_upload_target(p_supplier,p_revision) then return false;end if;
 perform 1 from public.supplier_trip_revisions where id=p_revision for update;
 if (select count(*) from public.supplier_revision_photos where revision_id=p_revision)>=20 or p_path not like p_supplier::text||'/'||p_revision::text||'/'||p_id::text||'.%' then return false;end if;
 insert into public.supplier_revision_photos(id,revision_id,private_path) values(p_id,p_revision,p_path);return true;
end $$;
revoke all on function public.supplier_revision_upload_target(uuid,uuid),public.supplier_register_photo(uuid,uuid,uuid,text) from public,anon;
grant execute on function public.supplier_revision_upload_target(uuid,uuid),public.supplier_register_photo(uuid,uuid,uuid,text) to authenticated;
-- End refresh sessions as well as denying every existing JWT through membership.
create function marketplace_private.end_removed_supplier_sessions() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.active and not new.active and to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id=$1' using new.user_id;end if;return new;
end $$;
create trigger supplier_member_session_end after update of active on public.supplier_users for each row execute function marketplace_private.end_removed_supplier_sessions();
revoke all on function marketplace_private.end_removed_supplier_sessions() from public,anon,authenticated;
create function public.marketplace_supplier_note(p_id uuid,p_version integer,p_note text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_ops') or length(coalesce(p_note,''))>1000 or p_note~'[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+' or p_note~'[0-9][0-9 +()-]{6,}[0-9]' then return false;end if;
 update public.supplier_fulfilment_requests set ops_note=nullif(btrim(p_note),''),version=version+1 where id=p_id and version=p_version and state<>'cancelled';return found;
end $$;
revoke all on function public.marketplace_supplier_note(uuid,integer,text) from public,anon;
grant execute on function public.marketplace_supplier_note(uuid,integer,text) to authenticated;
create function marketplace_private.end_suspended_supplier_sessions() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.state='suspended' and old.state<>'suspended' and to_regclass('auth.sessions') is not null then execute 'delete from auth.sessions where user_id in(select user_id from public.supplier_users where supplier_id=$1)' using new.supplier_id;end if;return new;
end $$;
create trigger supplier_account_session_end after update of state on public.supplier_accounts for each row execute function marketplace_private.end_suspended_supplier_sessions();
revoke all on function marketplace_private.end_suspended_supplier_sessions() from public,anon,authenticated;
commit;
