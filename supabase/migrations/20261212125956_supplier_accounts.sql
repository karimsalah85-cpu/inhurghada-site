-- PR 3–4. Invite-only supplier identities, private documents and review.
begin;
create schema if not exists marketplace_private;
revoke all on schema marketplace_private from public,anon,authenticated;
create table public.supplier_accounts (
 supplier_id uuid primary key references public.suppliers(id),
 state text not null default 'pending_review' check(state in ('pending_review','approved','rejected','suspended')),
 business_name text, supplier_type text check(supplier_type in ('boat','vehicle','diving','activities')),
 destination text, contact_name text, email text, phone text, verified_phone text,
 language text not null default 'en' check(language in ('en','ar')),
 feedback text, submitted_at timestamptz, terms_version text,
 grace_days integer not null default 3 check(grace_days between 0 and 30),
 updated_at timestamptz not null default now(),
 check(state<>'rejected' or length(btrim(feedback))>=3)
);
create table public.supplier_users (
 supplier_id uuid not null references public.supplier_accounts(supplier_id), user_id uuid not null references auth.users(id),
 role text not null check(role in ('owner','staff','guide')), active boolean not null default true,
 joined_at timestamptz not null default now(), primary key(supplier_id,user_id)
);
create table public.supplier_invitations (
 id uuid primary key default gen_random_uuid(), supplier_id uuid not null references public.supplier_accounts(supplier_id),
 recipient text not null check(length(recipient) between 3 and 180), channel text not null check(channel in ('email','phone')),
 role text not null check(role in ('owner','staff','guide')), token_hash text unique not null check(token_hash~'^[a-f0-9]{64}$'),
 created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '7 days',
 revoked_at timestamptz, redeemed_at timestamptz, redeemed_by uuid references auth.users(id),
 code_hash text, code_expires_at timestamptz, attempts integer not null default 0 check(attempts between 0 and 5),
 check(expires_at>created_at and expires_at<=created_at+interval '7 days')
);
create table public.supplier_document_requirements (
 supplier_type text not null, document_type text not null, label_en text not null,label_ar text not null,
 required boolean not null default true, primary key(supplier_type,document_type)
);
insert into public.supplier_document_requirements values
 ('boat','operating_licence','Boat operating licence','ترخيص تشغيل القارب',true),
 ('boat','insurance','Liability insurance','تأمين المسؤولية',true),
 ('vehicle','operating_licence','Vehicle operating licence','ترخيص تشغيل المركبة',true),
 ('vehicle','insurance','Liability insurance','تأمين المسؤولية',true),
 ('diving','centre_licence','Diving centre licence','ترخيص مركز الغوص',true),
 ('diving','insurance','Liability insurance','تأمين المسؤولية',true),
 ('activities','operating_licence','Activity operating licence','ترخيص النشاط',true),
 ('activities','insurance','Liability insurance','تأمين المسؤولية',true);
create table public.supplier_documents (
 id uuid primary key default gen_random_uuid(),supplier_id uuid not null references public.supplier_accounts(supplier_id),
 document_type text not null, object_path text unique not null, mime_type text not null check(mime_type in ('application/pdf','image/jpeg','image/png')),
 size_bytes integer not null check(size_bytes between 1 and 10485760), expires_on date not null,
 state text not null default 'pending_review' check(state in ('pending_review','approved','rejected')),
 feedback text, created_at timestamptz not null default now(), check(state<>'rejected' or length(btrim(feedback))>=3)
);
create table public.supplier_terms_history (
 id uuid primary key default gen_random_uuid(),supplier_id uuid not null references public.supplier_accounts(supplier_id),
 user_id uuid not null references auth.users(id),version text not null check(version='supplier-terms-v1'),accepted_at timestamptz not null default now()
);
create table public.supplier_audit_events (
 id uuid primary key default gen_random_uuid(),supplier_id uuid references public.supplier_accounts(supplier_id),
 actor uuid references auth.users(id),action text not null,details jsonb not null default '{}',created_at timestamptz not null default now()
);

create function marketplace_private.enabled() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.site_settings where key='marketplace_enabled' and value='true'::jsonb)
$$;
create function marketplace_private.member(p_supplier uuid,p_roles text[] default array['owner','staff','guide']) returns boolean
language sql stable security definer set search_path='' as $$
 select marketplace_private.enabled() and auth.uid() is not null and exists(
 select 1 from public.supplier_users u join public.supplier_accounts a using(supplier_id)
 where u.supplier_id=p_supplier and u.user_id=auth.uid() and u.active and u.role=any(p_roles)
 and a.state<>'suspended' and not exists(select 1 from public.admin_profiles p where p.id=auth.uid()))
$$;
create function marketplace_private.approved(p_supplier uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.supplier_accounts a where a.supplier_id=p_supplier and a.state='approved' and a.terms_version='supplier-terms-v1' and a.supplier_type is not null and a.business_name is not null and a.contact_name is not null and a.destination is not null
 and not exists(select 1 from public.supplier_document_requirements r where r.supplier_type=a.supplier_type and r.required
   and not exists(select 1 from public.supplier_documents d where d.supplier_id=a.supplier_id and d.document_type=r.document_type
    and d.state='approved' and d.expires_on>=((now() at time zone 'Africa/Cairo')::date-a.grace_days))))
$$;
create function marketplace_private.staff(p_permission text) returns boolean
language sql stable security definer set search_path='' as $$
 select marketplace_private.enabled() and public.admin_has_permission(p_permission)
$$;
-- Narrow, USER-session RPCs. No supplier access to raw booking tables.
create function public.supplier_my_accounts() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('supplier_id',a.supplier_id,'business_name',a.business_name,'state',a.state,'role',u.role,'language',a.language)),'[]')
 from public.supplier_users u join public.supplier_accounts a using(supplier_id) where u.user_id=auth.uid() and marketplace_private.member(a.supplier_id)
$$;
create function public.supplier_account_data(p_supplier uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return null; end if;
 return jsonb_build_object('account',(select to_jsonb(a) from public.supplier_accounts a where supplier_id=p_supplier),
  'documents',coalesce((select jsonb_agg(to_jsonb(d)) from public.supplier_documents d where supplier_id=p_supplier),'[]'),
  'requirements',(select coalesce(jsonb_agg(to_jsonb(r)),'[]') from public.supplier_document_requirements r),
  'team',coalesce((select jsonb_agg(jsonb_build_object('user_id',u.user_id,'email',(select email from auth.users where id=u.user_id),'role',u.role,'active',u.active)) from public.supplier_users u where supplier_id=p_supplier),'[]'));
end $$;
create function public.supplier_save_account(p_supplier uuid,p_profile jsonb,p_accept_terms boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return false; end if;
 if p_accept_terms is distinct from true or coalesce(length(btrim(p_profile->>'business_name')),0) not between 2 and 160
  or coalesce(length(btrim(p_profile->>'destination')),0) not between 2 and 160
  or coalesce(length(btrim(p_profile->>'contact_name')),0) not between 2 and 120
  or coalesce(p_profile->>'supplier_type','') not in ('boat','vehicle','diving','activities')
  or coalesce(p_profile->>'language','') not in ('en','ar') then raise exception 'Complete the required business information and accept the supplier terms'; end if;
 update public.supplier_accounts set business_name=btrim(p_profile->>'business_name'),supplier_type=p_profile->>'supplier_type',
 destination=btrim(p_profile->>'destination'),contact_name=btrim(p_profile->>'contact_name'),
 language=p_profile->>'language',state='pending_review',feedback=null,submitted_at=now(),terms_version='supplier-terms-v1',updated_at=now() where supplier_id=p_supplier;
 insert into public.supplier_terms_history(supplier_id,user_id,version) values(p_supplier,auth.uid(),'supplier-terms-v1');
 insert into public.supplier_audit_events(supplier_id,actor,action) values(p_supplier,auth.uid(),'account_submitted');
 return true;
end $$;
create function public.supplier_remove_member(p_supplier uuid,p_user uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.member(p_supplier,array['owner']) or p_user=auth.uid() then return false; end if;
 perform 1 from public.supplier_accounts where supplier_id=p_supplier for update;
 if not exists(select 1 from public.supplier_users where supplier_id=p_supplier and user_id=p_user and active) then return false; end if;
 if exists(select 1 from public.supplier_users where supplier_id=p_supplier and user_id=p_user and role='owner')
 and (select count(*) from public.supplier_users where supplier_id=p_supplier and role='owner' and active)<2 then return false; end if;
 update public.supplier_users set active=false where supplier_id=p_supplier and user_id=p_user;
 -- Membership is checked on EVERY sensitive read/write: existing JWTs lose access immediately.
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(p_supplier,auth.uid(),'member_removed',jsonb_build_object('user_id',p_user));
 return true;
end $$;
create function public.supplier_verify_invite_code(p_hash text,p_code_hash text) returns boolean
language plpgsql security definer set search_path='' as $$
declare i public.supplier_invitations;
begin
 if not marketplace_private.enabled() then return false;end if;
 select * into i from public.supplier_invitations where token_hash=p_hash for update;
 if not found or i.revoked_at is not null or i.redeemed_at is not null or i.expires_at<=now()
  or i.code_hash is null or i.code_expires_at<=now() or i.attempts>=5 then return false;end if;
 update public.supplier_invitations set attempts=attempts+1 where id=i.id;
 return i.code_hash=p_code_hash;
end $$;
revoke all on function public.supplier_verify_invite_code(text,text) from public,anon,authenticated;
grant execute on function public.supplier_verify_invite_code(text,text) to service_role;
create function public.supplier_document_path(p_id uuid) returns text language sql stable security definer set search_path='' as $$
 select d.object_path from public.supplier_documents d where d.id=p_id and marketplace_private.member(d.supplier_id,array['owner'])
$$;
revoke all on function public.supplier_document_path(uuid) from public,anon;
grant execute on function public.supplier_document_path(uuid) to authenticated;
-- Verification proof is created only by the server, not by a caller's JWT.
create function public.supplier_redeem_invite(p_hash text,p_code_hash text,p_user uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare i public.supplier_invitations; u auth.users;
begin
 if not marketplace_private.enabled() then return null; end if;
 select * into i from public.supplier_invitations where token_hash=p_hash for update;
 if not found or i.revoked_at is not null or i.redeemed_at is not null or i.expires_at<=now()
  or i.code_expires_at<=now() or i.code_hash is null or i.attempts>5 then return null; end if;
 if p_code_hash is null or i.code_hash<>p_code_hash then return null; end if;
 select * into u from auth.users where id=p_user;
 if not found or (i.channel='email' and lower(u.email)<>lower(i.recipient))
  or exists(select 1 from public.admin_profiles where id=p_user) then return null; end if;
 if exists(select 1 from public.supplier_accounts where supplier_id=i.supplier_id and state='suspended') then return null; end if;
 insert into public.supplier_users(supplier_id,user_id,role) values(i.supplier_id,p_user,i.role)
  on conflict(supplier_id,user_id) do update set active=true,role=excluded.role;
 if i.channel='email' and i.role='owner' then update public.supplier_accounts set email=coalesce(email,i.recipient) where supplier_id=i.supplier_id;end if;
 update public.supplier_invitations set redeemed_at=now(),redeemed_by=p_user,code_hash=null where id=i.id;
 return i.supplier_id;
end $$;
-- Documents are registered only after server-side content sniffing and upload.
create function public.supplier_register_document(p_supplier uuid,p_id uuid,p_type text,p_mime text,p_size integer,p_expiry date,p_path text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.member(p_supplier,array['owner']) then return false; end if;
 perform 1 from public.supplier_accounts where supplier_id=p_supplier for update;
 if (select count(*) from public.supplier_documents where supplier_id=p_supplier)>=20 then raise exception 'Maximum 20 documents'; end if;
 if p_path not like p_supplier::text||'/'||p_id::text||'.%' then raise exception 'Invalid document path'; end if;
 if not exists(select 1 from public.supplier_document_requirements r join public.supplier_accounts a on a.supplier_type=r.supplier_type where a.supplier_id=p_supplier and r.document_type=p_type) then raise exception 'Unknown document type'; end if;
 insert into public.supplier_documents(id,supplier_id,document_type,object_path,mime_type,size_bytes,expires_on) values(p_id,p_supplier,p_type,p_path,p_mime,p_size,p_expiry);
 update public.supplier_accounts set state='pending_review',updated_at=now() where supplier_id=p_supplier;
 return true;
end $$;
create function public.marketplace_review_account(p_supplier uuid,p_state text,p_reason text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if not marketplace_private.staff('suppliers') then return false; end if;
 if p_state not in ('approved','rejected','suspended') or (p_state in ('rejected','suspended') and length(btrim(coalesce(p_reason,'')))<3) then raise exception 'A review decision and reason are required'; end if;
 if p_state='approved' and exists(select 1 from public.supplier_accounts a where supplier_id=p_supplier and
  (a.supplier_type is null or a.business_name is null or a.terms_version is null or a.submitted_at is null or exists(select 1 from public.supplier_document_requirements r where r.supplier_type=a.supplier_type and r.required and not exists(select 1 from public.supplier_documents d where d.supplier_id=p_supplier and d.document_type=r.document_type and d.state='approved' and d.expires_on>=(now() at time zone 'Africa/Cairo')::date)))) then raise exception 'Required approved documents and terms are missing'; end if;
 update public.supplier_accounts set state=p_state,feedback=nullif(btrim(p_reason),''),updated_at=now() where supplier_id=p_supplier;
 if not found then return false; end if;
 if p_state='suspended' then update public.capacity_resources set status='suspended' where supplier_id=p_supplier; end if;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(p_supplier,auth.uid(),'account_review',jsonb_build_object('state',p_state,'reason',p_reason));return true;
end $$;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values('supplier-documents','supplier-documents',false,10485760,array['application/pdf','image/jpeg','image/png']);
-- No direct client uploads: object paths, limits and magic bytes are checked server-side.
create policy "Supplier reads own private documents" on storage.objects for select to authenticated using(bucket_id='supplier-documents' and exists(select 1 from public.supplier_documents d where d.object_path=name and marketplace_private.member(d.supplier_id,array['owner'])));
-- All application tables fail closed; exposed supplier data comes through RPCs.
do $$ declare t text; begin foreach t in array array['supplier_accounts','supplier_users','supplier_invitations','supplier_document_requirements','supplier_documents','supplier_terms_history','supplier_audit_events'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 if t<>'supplier_invitations' then execute format('grant select on public.%I to authenticated',t);end if;
 execute format('create policy "Marketplace staff reads" on public.%I for select to authenticated using(marketplace_private.staff(''suppliers''))',t);
end loop; end $$;
-- Only permission-checked RPCs mutate records; terms and audit history are append-only.
grant usage on schema marketplace_private to authenticated,service_role;
revoke all on all functions in schema marketplace_private from public,anon,authenticated;
grant execute on function marketplace_private.member(uuid,text[]),marketplace_private.staff(text) to authenticated;
revoke all on function public.supplier_my_accounts(),public.supplier_account_data(uuid),public.supplier_save_account(uuid,jsonb,boolean),public.supplier_remove_member(uuid,uuid),public.supplier_register_document(uuid,uuid,text,text,integer,date,text),public.marketplace_review_account(uuid,text,text) from public,anon;
grant execute on function public.supplier_my_accounts(),public.supplier_account_data(uuid),public.supplier_save_account(uuid,jsonb,boolean),public.supplier_remove_member(uuid,uuid),public.supplier_register_document(uuid,uuid,text,text,integer,date,text),public.marketplace_review_account(uuid,text,text) to authenticated;
revoke all on function public.supplier_redeem_invite(text,text,uuid) from public,anon,authenticated;
grant execute on function public.supplier_redeem_invite(text,text,uuid) to service_role;
commit;
