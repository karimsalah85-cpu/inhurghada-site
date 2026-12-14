-- Suppliers may create their own account with a proven email address.
-- Creating an account grants no booking, guest, capacity or publication access:
-- those stay behind marketplace_private.approved(), i.e. an admin decision.
begin;
alter table public.supplier_accounts add column self_registered boolean not null default false;

-- Short-lived, server-only. Nothing is created in Auth or suppliers until the code is proven.
create table public.supplier_signups (
 id uuid primary key default gen_random_uuid(),
 token_hash text unique not null check(token_hash~'^[a-f0-9]{64}$'),
 email text not null check(email=lower(btrim(email)) and length(email)<=180 and email~'^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
 business_name text not null check(length(btrim(business_name)) between 2 and 160),
 contact_name text not null check(length(btrim(contact_name)) between 2 and 120),
 phone text not null check(length(phone) between 7 and 40),
 supplier_type text not null check(supplier_type in ('boat','vehicle','diving','activities')),
 destination text not null check(length(btrim(destination)) between 2 and 160),
 language text not null default 'en' check(language in ('en','ar')),
 terms_version text not null check(terms_version='supplier-terms-v1'),
 code_hash text not null check(code_hash~'^[a-f0-9]{64}$'),
 attempts integer not null default 0 check(attempts between 0 and 5),
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '15 minutes'
);
alter table public.supplier_signups enable row level security;
revoke all on public.supplier_signups from public,anon,authenticated;
grant all on public.supplier_signups to service_role;

-- Compare businesses, not formatting: 01004933150, +20 100 493 3150 and 0020100... are one phone.
create function marketplace_private.phone_key(p text) returns text language sql immutable set search_path='' as $$
 select case when length(regexp_replace(coalesce(p,''),'[^0-9]','','g'))>=9 then right(regexp_replace(p,'[^0-9]','','g'),9) end
$$;
create function marketplace_private.name_key(p text) returns text language sql immutable set search_path='' as $$
 select nullif(regexp_replace(lower(coalesce(p,'')),'[[:space:][:punct:]]','','g'),'')
$$;
-- The phone already belongs to a business somebody else signs in to.
create function marketplace_private.phone_taken(p_phone text,p_email text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.supplier_accounts a join public.suppliers s on s.id=a.supplier_id
  where a.state<>'rejected' and marketplace_private.phone_key(p_phone) in (marketplace_private.phone_key(a.phone),marketplace_private.phone_key(a.verified_phone),marketplace_private.phone_key(s.phone))
  and exists(select 1 from public.supplier_users u where u.supplier_id=a.supplier_id and u.active and u.role='owner')
  and not exists(select 1 from public.supplier_users u join auth.users x on x.id=u.user_id where u.supplier_id=a.supplier_id and u.active and u.role='owner' and lower(x.email)=lower(p_email)))
$$;
-- Checked only after the applicant proved their email, so it cannot be used to probe phone numbers anonymously.
create function public.supplier_signup_duplicate(p_hash text,p_code_hash text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.supplier_signups s where s.token_hash=p_hash and s.code_hash=p_code_hash and s.expires_at>now() and marketplace_private.phone_taken(s.phone,s.email)
  and not exists(select 1 from public.supplier_users u join auth.users x on x.id=u.user_id where lower(x.email)=s.email and u.active and u.role='owner'))
$$;
create function public.supplier_signup_status(p_email text) returns text language sql stable security definer set search_path='' as $$
 select case
  when not marketplace_private.enabled() then 'closed'
  when exists(select 1 from public.admin_profiles p left join auth.users a on a.id=p.id where lower(a.email)=lower(p_email) or lower(p.email)=lower(p_email)) then 'staff'
  when exists(select 1 from auth.users a join public.supplier_users u on u.user_id=a.id join public.supplier_accounts s using(supplier_id) where lower(a.email)=lower(p_email) and s.state='suspended') then 'blocked'
  else 'open' end
$$;

create function public.supplier_signup_verify(p_hash text,p_code_hash text) returns text language plpgsql security definer set search_path='' as $$
declare s public.supplier_signups;
begin
 select * into s from public.supplier_signups where token_hash=p_hash for update;
 if not found or s.expires_at<=now() or s.attempts>=5 then return 'expired';end if;
 -- Count every guess, including concurrent ones, before comparing.
 update public.supplier_signups set attempts=attempts+1 where id=s.id;
 return case when s.code_hash=p_code_hash then 'ok' else 'wrong' end;
end $$;

create function public.supplier_signup_complete(p_hash text,p_code_hash text,p_user uuid) returns uuid language plpgsql security definer set search_path='' as $$
declare s public.supplier_signups;target uuid;invite uuid;
begin
 -- Acquire the shared completion lock before any row lock to avoid cycles
 -- between two proven signup requests for the same email.
 perform pg_advisory_xact_lock(hashtextextended('supplier-signup',0));
 select * into s from public.supplier_signups where token_hash=p_hash for update;
 if not found or s.expires_at<=now() or p_code_hash is null or s.code_hash<>p_code_hash then return null;end if;
 if not exists(select 1 from auth.users where id=p_user and lower(email)=s.email) then return null;end if;
 if public.supplier_signup_status(s.email)<>'open' then return null;end if;
 delete from public.supplier_signups where email=s.email;

 -- A returning owner proved the same email: sign in, never duplicate the business.
 select u.supplier_id into target from public.supplier_users u join public.supplier_accounts a using(supplier_id)
  where u.user_id=p_user and u.active and u.role='owner' order by (a.state='approved') desc,u.joined_at limit 1;
 if target is not null then return target;end if;
 if marketplace_private.phone_taken(s.phone,s.email) then return null;end if;

 -- An owner already invited, or already approved as an applicant, joins that account.
 select i.id,i.supplier_id into invite,target from public.supplier_invitations i join public.supplier_accounts a using(supplier_id)
  where i.channel='email' and i.role='owner' and lower(i.recipient)=s.email and i.revoked_at is null and i.redeemed_at is null and i.expires_at>now() and a.state<>'suspended'
  order by i.created_at desc limit 1 for update of i;
 if target is null then
  select p.supplier_id into target from public.partner_applications p join public.supplier_accounts a on a.supplier_id=p.supplier_id
   where lower(p.email)=s.email and p.state='approved' and a.state<>'suspended' and not exists(select 1 from public.supplier_users u where u.supplier_id=p.supplier_id)
   order by p.created_at desc limit 1;
 end if;
 -- A business the office already lists under this proven email, when there is exactly one.
 if target is null and (select count(*) from public.suppliers x where lower(btrim(x.email))=s.email)=1 then
  select x.id into target from public.suppliers x where lower(btrim(x.email))=s.email and not exists(select 1 from public.supplier_users u where u.supplier_id=x.id)
   and not exists(select 1 from public.supplier_accounts a where a.supplier_id=x.id and a.state='suspended');
  if target is not null then insert into public.supplier_accounts(supplier_id) values(target) on conflict do nothing;end if;
 end if;

 if target is null then
  insert into public.suppliers(name,contact_name,phone,email,active) values(btrim(s.business_name),btrim(s.contact_name),s.phone,s.email,false) returning id into target;
  insert into public.supplier_accounts(supplier_id,business_name,contact_name,supplier_type,destination,email,phone,language,self_registered)
   values(target,btrim(s.business_name),btrim(s.contact_name),s.supplier_type,btrim(s.destination),s.email,s.phone,s.language,true);
 else
  update public.supplier_accounts set business_name=coalesce(business_name,btrim(s.business_name)),contact_name=coalesce(contact_name,btrim(s.contact_name)),
   supplier_type=coalesce(supplier_type,s.supplier_type),destination=coalesce(destination,btrim(s.destination)),email=coalesce(email,s.email),phone=coalesce(phone,s.phone) where supplier_id=target;
 end if;
 update public.supplier_accounts set terms_version=s.terms_version,submitted_at=coalesce(submitted_at,now()),updated_at=now() where supplier_id=target;
 insert into public.supplier_users(supplier_id,user_id,role) values(target,p_user,'owner') on conflict(supplier_id,user_id) do update set active=true,role='owner';
 if invite is not null then update public.supplier_invitations set redeemed_at=now(),redeemed_by=p_user,code_hash=null where id=invite;end if;
 insert into public.supplier_terms_history(supplier_id,user_id,version) values(target,p_user,s.terms_version);
 insert into public.supplier_audit_events(supplier_id,actor,action) values(target,p_user,'account_created');
 update public.partner_applications set state='approved',supplier_id=target,reviewed_at=now(),review_reason='Applicant created a verified account' where lower(email)=s.email and state='pending';
 return target;
end $$;

-- Possible duplicates for the reviewing admin: same email, phone or business name.
create function public.marketplace_possible_duplicates() returns jsonb language sql stable security definer set search_path='' as $$
 select case when marketplace_private.staff('marketplace_approve') then coalesce((select jsonb_agg(jsonb_build_object('supplier_id',m.id,'name',m.name,'reason',m.reason)) from (
  select a.supplier_id id,o.name,concat_ws(', ',
   case when lower(btrim(coalesce(a.email,s.email)))=lower(btrim(coalesce(oa.email,o.email))) then 'email' end,
   case when marketplace_private.phone_key(coalesce(a.phone,s.phone))=marketplace_private.phone_key(coalesce(oa.phone,o.phone)) then 'phone' end,
   case when marketplace_private.name_key(coalesce(a.business_name,s.name))=marketplace_private.name_key(coalesce(oa.business_name,o.name)) then 'business name' end) reason
  from public.supplier_accounts a join public.suppliers s on s.id=a.supplier_id join public.suppliers o on o.id<>s.id left join public.supplier_accounts oa on oa.supplier_id=o.id
  where coalesce(oa.state,'')<>'rejected') m where m.reason<>''),'[]') else null end
$$;
-- An owner invitation must not attach a second business to an email that already has one.
create function public.supplier_owner_business(p_email text,p_supplier uuid) returns text language sql stable security definer set search_path='' as $$
 select coalesce(a.business_name,s.name) from public.supplier_accounts a join public.suppliers s on s.id=a.supplier_id
  where a.supplier_id<>p_supplier and a.state<>'rejected' and exists(select 1 from public.supplier_users u join auth.users x on x.id=u.user_id where u.supplier_id=a.supplier_id and u.active and u.role='owner' and lower(x.email)=lower(btrim(p_email)))
  limit 1
$$;
-- The retired application queue must reuse a business that was already prepared for the same email.
do $$ declare definition text:=pg_get_functiondef('public.marketplace_review_partner_application(uuid,boolean,text)'::regprocedure);patched text;
begin
 patched:=replace(definition,'if p_approve then
  insert into public.suppliers','if p_approve then
  select p.supplier_id into s from public.partner_applications p join public.supplier_accounts x on x.supplier_id=p.supplier_id where lower(p.email)=lower(a.email) and p.state=''approved'' and x.state not in (''rejected'',''suspended'') order by p.created_at limit 1;
 end if;
 if p_approve and s is null then
  insert into public.suppliers');
 if patched=definition or position('elsif' in patched)>0 then raise exception 'Unexpected partner review function';end if;
 patched:=replace(patched,' else
  if coalesce(length(btrim(p_reason)),0)',' elsif not p_approve then
  if coalesce(length(btrim(p_reason)),0)');
 if position('elsif not p_approve' in patched)=0 then raise exception 'Unexpected partner review function';end if;
 execute patched;
end $$;

-- True once, when terms and every required document are in and waiting for review.
create function public.supplier_ready_for_review(p_supplier uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.supplier_accounts a where a.supplier_id=p_supplier and a.state='pending_review' and a.terms_version is not null and a.supplier_type is not null
  and not exists(select 1 from public.supplier_document_requirements r where r.supplier_type=a.supplier_type and r.required
   and not exists(select 1 from public.supplier_documents d where d.supplier_id=a.supplier_id and d.document_type=r.document_type and d.state<>'rejected' and d.expires_on>=(now() at time zone 'Africa/Cairo')::date)))
$$;

-- A self-registered business becomes selectable only through an admin approval.
create function marketplace_private.activate_self_registered() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.self_registered and new.state='approved' and old.state<>'approved' then update public.suppliers set active=true where id=new.supplier_id;end if;
 if new.self_registered and new.state in ('rejected','suspended') and old.state is distinct from new.state then update public.suppliers set active=false where id=new.supplier_id;end if;
 return new;
end $$;
create trigger activate_self_registered_supplier after update of state on public.supplier_accounts for each row execute function marketplace_private.activate_self_registered();

-- Database-level stop: no screen or API can hand a booking to an unreviewed business.
create function marketplace_private.guard_unreviewed_supplier() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.supplier_id is not null and exists(select 1 from public.supplier_accounts a join public.suppliers s on s.id=a.supplier_id where a.supplier_id=new.supplier_id and a.self_registered and not s.active) then
  raise exception 'This supplier has not been approved yet';
 end if;
 return new;
end $$;
create trigger guard_unreviewed_assignment before insert or update of supplier_id on public.booking_assignments for each row execute function marketplace_private.guard_unreviewed_supplier();
create trigger guard_unreviewed_request before insert or update of supplier_id on public.supplier_booking_requests for each row execute function marketplace_private.guard_unreviewed_supplier();

revoke all on function marketplace_private.activate_self_registered(),marketplace_private.guard_unreviewed_supplier(),marketplace_private.phone_key(text),marketplace_private.name_key(text),marketplace_private.phone_taken(text,text) from public,anon,authenticated;
revoke all on function public.marketplace_possible_duplicates() from public,anon;
grant execute on function public.marketplace_possible_duplicates() to authenticated;
revoke all on function public.supplier_signup_duplicate(text,text),public.supplier_owner_business(text,uuid),public.supplier_signup_status(text),public.supplier_signup_verify(text,text),public.supplier_signup_complete(text,text,uuid),public.supplier_ready_for_review(uuid) from public,anon,authenticated;
grant execute on function public.supplier_signup_duplicate(text,text),public.supplier_owner_business(text,uuid),public.supplier_signup_status(text),public.supplier_signup_verify(text,text),public.supplier_signup_complete(text,text,uuid),public.supplier_ready_for_review(uuid) to service_role;
commit;
