-- Admin support retains the admin identity; no supplier password/JWT is issued.
begin;
create table marketplace_private.support_sessions (
 token_hash text primary key check(token_hash ~ '^[a-f0-9]{64}$'),
 actor uuid not null references auth.users(id), supplier_id uuid not null references public.supplier_accounts(supplier_id),
 reason text not null check(length(btrim(reason)) between 3 and 300),
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '30 minutes', revoked_at timestamptz
);
alter table marketplace_private.support_sessions enable row level security;
revoke all on marketplace_private.support_sessions from public,anon,authenticated;
create function marketplace_private.support_valid(p_hash text,p_actor uuid,p_supplier uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select marketplace_private.enabled() and exists(
 select 1 from marketplace_private.support_sessions s join public.admin_profiles p on p.id=s.actor
 join public.supplier_accounts a on a.supplier_id=s.supplier_id
 where s.token_hash=p_hash and s.actor=p_actor and s.supplier_id=p_supplier and s.revoked_at is null and s.expires_at>now()
 and p.active and p.role in ('owner','manager') and a.state<>'suspended'
 and (p.role='owner' or exists(select 1 from public.admin_role_permissions r where r.role=p.role and r.permission='marketplace_approve' and r.allowed)))
$$;
revoke all on function marketplace_private.support_valid(text,uuid,uuid) from public,anon,authenticated;
create or replace function marketplace_private.member(p_supplier uuid,p_roles text[] default array['owner','staff','guide']) returns boolean
language sql stable security definer set search_path='' as $$
 select marketplace_private.enabled() and auth.uid() is not null and (
 ('owner'=any(p_roles) and marketplace_private.support_valid(current_setting('marketplace.support_hash',true),auth.uid(),p_supplier))
 or exists(select 1 from public.supplier_users u join public.supplier_accounts a using(supplier_id)
 where u.supplier_id=p_supplier and u.user_id=auth.uid() and u.active and u.role=any(p_roles)
 and a.state<>'suspended' and not exists(select 1 from public.admin_profiles p where p.id=auth.uid())))
$$;
create function public.marketplace_start_support(p_supplier uuid,p_hash text,p_reason text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('marketplace_approve') or not exists(select 1 from public.admin_profiles where id=auth.uid() and active and role in ('owner','manager'))
 or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' or coalesce(length(btrim(p_reason)),0) not between 3 and 300
 or not exists(select 1 from public.supplier_accounts where supplier_id=p_supplier and state<>'suspended') then return false;end if;
 perform 1 from public.admin_profiles where id=auth.uid() for update;
 update marketplace_private.support_sessions set revoked_at=now() where actor=auth.uid() and revoked_at is null;
 insert into marketplace_private.support_sessions(token_hash,actor,supplier_id,reason) values(p_hash,auth.uid(),p_supplier,btrim(p_reason));
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(p_supplier,auth.uid(),'admin_support_started',jsonb_build_object('reason',btrim(p_reason),'expires_at',now()+interval '30 minutes'));
 return true;
end $$;
create function public.marketplace_end_support(p_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
declare s uuid;
begin
 update marketplace_private.support_sessions set revoked_at=now() where token_hash=p_hash and actor=auth.uid() and revoked_at is null returning supplier_id into s;
 if found then insert into public.supplier_audit_events(supplier_id,actor,action) values(s,auth.uid(),'admin_support_ended');end if;
 return true;
end $$;
alter table public.supplier_upload_intents add column support_token_hash text references marketplace_private.support_sessions(token_hash);
-- Fixed allowlist; all existing supplier functions retain their supplier/resource/request checks.
create function public.marketplace_support_call(p_hash text,p_function text,p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare s uuid;result jsonb;previous text:=current_setting('marketplace.support_hash',true);profile jsonb;
begin
 select supplier_id into s from marketplace_private.support_sessions where token_hash=p_hash and actor=auth.uid();
 if s is null or not marketplace_private.support_valid(p_hash,auth.uid(),s) then raise exception 'Support session unavailable';end if;
 if p_args ? 'p_supplier' and (p_args->>'p_supplier')::uuid is distinct from s then raise exception 'Supplier scope mismatch';end if;
 perform set_config('marketplace.support_hash',p_hash,true);
 case p_function
 when 'supplier_my_accounts' then
 select jsonb_build_array(jsonb_build_object('supplier_id',a.supplier_id,'business_name',left(coalesce(a.business_name,p.name),160),'state',a.state,'role','owner','language',a.language)) into result from public.supplier_accounts a join public.suppliers p on p.id=a.supplier_id where a.supplier_id=s;
 when 'supplier_account_data' then result:=public.supplier_account_data(s);
 when 'supplier_revisions' then result:=public.supplier_revisions(s);
 when 'supplier_pending_invites' then result:=public.supplier_pending_invites(s);
 when 'supplier_portal_bookings' then result:=public.supplier_portal_bookings(s);
 when 'supplier_departures' then result:=public.supplier_departures(s);
 when 'supplier_document_path' then result:=to_jsonb(public.supplier_document_path((p_args->>'p_id')::uuid));
 when 'supplier_reply_request' then result:=to_jsonb(public.supplier_reply_request((p_args->>'p_id')::uuid,(p_args->>'p_version')::integer,p_args->>'p_action',coalesce(p_args->>'p_reason','')));
 when 'supplier_set_departure' then result:=to_jsonb(public.supplier_set_departure(s,(p_args->>'p_resource')::uuid,(p_args->>'p_date')::date,(p_args->>'p_time')::time,(p_args->>'p_capacity')::integer,(p_args->>'p_blocked')::boolean));
 when 'supplier_request_capacity' then result:=to_jsonb(public.supplier_request_capacity(s,(p_args->>'p_resource')::uuid,(p_args->>'p_capacity')::integer));
 when 'supplier_save_revision' then result:=to_jsonb(public.supplier_save_revision(s,(p_args->>'p_id')::uuid,p_args->'p_data',(p_args->>'p_submit')::boolean));
 when 'supplier_prepare_upload' then
 result:=to_jsonb(public.supplier_prepare_upload((p_args->>'p_id')::uuid,s,p_args->>'p_kind',(p_args->>'p_revision')::uuid,p_args->>'p_path',p_args->>'p_mime',(p_args->>'p_size')::integer,p_args->>'p_type',(p_args->>'p_expiry')::date));
 if result='true'::jsonb then update public.supplier_upload_intents set support_token_hash=p_hash where id=(p_args->>'p_id')::uuid and user_id=auth.uid();end if;
 when 'supplier_upload_intent' then result:=public.supplier_upload_intent((p_args->>'p_id')::uuid);
 when 'supplier_save_account' then
 -- Admin assistance cannot attest that the supplier accepted contractual terms.
 profile:=p_args->'p_profile';
 if coalesce(length(btrim(profile->>'business_name')),0) not between 2 and 160 or coalesce(length(btrim(profile->>'destination')),0) not between 2 and 160
 or coalesce(length(btrim(profile->>'contact_name')),0) not between 2 and 120 or coalesce(profile->>'supplier_type','') not in ('boat','vehicle','diving','activities')
 or coalesce(profile->>'language','') not in ('en','ar') then raise exception 'Complete required business information';end if;
 update public.supplier_accounts set business_name=btrim(profile->>'business_name'),destination=btrim(profile->>'destination'),contact_name=btrim(profile->>'contact_name'),supplier_type=profile->>'supplier_type',language=profile->>'language',state='pending_review',feedback=null,updated_at=now() where supplier_id=s;
 result:='true'::jsonb;
 else raise exception 'Action unavailable in admin support';
 end case;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(s,auth.uid(),'admin_support_action',jsonb_build_object('function',p_function,'object_id',p_args->>'p_id'));
 perform set_config('marketplace.support_hash',coalesce(previous,''),true);
 return result;
exception when others then
 perform set_config('marketplace.support_hash',coalesce(previous,''),true);raise;
end $$;
revoke all on function public.marketplace_start_support(uuid,text,text),public.marketplace_end_support(text),public.marketplace_support_call(text,text,jsonb) from public,anon;
grant execute on function public.marketplace_start_support(uuid,text,text),public.marketplace_end_support(text),public.marketplace_support_call(text,text,jsonb) to authenticated;
create or replace function public.supplier_complete_verified_upload(p_id uuid,p_user uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare i public.supplier_upload_intents;a public.supplier_accounts;
begin
 select * into i from public.supplier_upload_intents where id=p_id and user_id=p_user for update;
 if not found or i.expires_at<=now() or not marketplace_private.enabled() then return false;end if;
 if (not exists(select 1 from public.supplier_users where supplier_id=i.supplier_id and user_id=p_user and active and role='owner') and not marketplace_private.support_valid(i.support_token_hash,p_user,i.supplier_id)) or exists(select 1 from public.supplier_accounts where supplier_id=i.supplier_id and state='suspended') then return false;end if;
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
 update public.supplier_upload_intents set completed_at=now() where id=p_id;
 if i.support_token_hash is not null then insert into public.supplier_audit_events(supplier_id,actor,action,details) values(i.supplier_id,p_user,'admin_support_upload_completed',jsonb_build_object('object_id',i.id));end if;
 return true;
end $$;
commit;
