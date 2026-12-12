begin;
create table public.partner_applications (
 id uuid primary key default gen_random_uuid(),business_name text not null check(length(business_name) between 2 and 160),
 contact_name text not null check(length(contact_name) between 2 and 120),email text not null check(length(email)<=180 and email~'^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'),
 phone text not null check(length(phone) between 7 and 40),supplier_type text not null check(supplier_type in ('boat','vehicle','diving','activities')),
 destination text not null check(length(destination) between 2 and 160),message text not null default '' check(length(message)<=1500),
 language text not null default 'en' check(language in ('en','ar','de','ru','pl','zh','it')),
 state text not null default 'pending' check(state in ('pending','approved','rejected')),supplier_id uuid references public.suppliers(id),
 created_at timestamptz not null default now(),reviewed_at timestamptz,reviewed_by uuid references auth.users(id),review_reason text,
 check(state<>'approved' or supplier_id is not null),check(state<>'rejected' or length(btrim(review_reason))>=3)
);
create unique index partner_application_pending_email on public.partner_applications(lower(email)) where state='pending';
alter table public.partner_applications enable row level security;
revoke all on public.partner_applications from public,anon,authenticated;
grant select on public.partner_applications to authenticated;
grant all on public.partner_applications to service_role;
create policy "Marketplace reviewers read partner applications" on public.partner_applications for select to authenticated using(public.admin_has_permission('marketplace_approve'));
create function public.marketplace_partner_applications() returns jsonb language sql stable security definer set search_path='' as $$
 select case when public.admin_has_permission('marketplace_approve') then coalesce((select jsonb_agg(to_jsonb(r)) from (select * from public.partner_applications order by created_at desc limit 100) r),'[]') else null end
$$;
create function public.marketplace_review_partner_application(p_id uuid,p_approve boolean,p_reason text default '') returns uuid language plpgsql security definer set search_path='' as $$
declare a public.partner_applications;s uuid;
begin
 if not public.admin_has_permission('marketplace_approve') then raise insufficient_privilege;end if;
 select * into a from public.partner_applications where id=p_id for update;
 if not found then raise exception 'Application unavailable';end if;
 if a.state='approved' and p_approve then return a.supplier_id;end if;
 if a.state<>'pending' then raise exception 'Application already reviewed';end if;
 if p_approve then
  insert into public.suppliers(name,contact_name,phone,email) values(a.business_name,a.contact_name,a.phone,a.email) returning id into s;
  insert into public.supplier_accounts(supplier_id,business_name,contact_name,supplier_type,destination,language) values(s,a.business_name,a.contact_name,a.supplier_type,a.destination,case when a.language='ar' then 'ar' else 'en' end);
 else
  if coalesce(length(btrim(p_reason)),0) not between 3 and 1000 then raise exception 'Rejection reason required';end if;
 end if;
 update public.partner_applications set state=case when p_approve then 'approved' else 'rejected' end,supplier_id=s,reviewed_at=now(),reviewed_by=auth.uid(),review_reason=left(p_reason,1000) where id=p_id;
 insert into public.supplier_audit_events(supplier_id,actor,action,details) values(s,auth.uid(),'partner_application_review',jsonb_build_object('application_id',p_id,'approved',p_approve));
 return coalesce(s,p_id);
end $$;
revoke all on function public.marketplace_partner_applications(),public.marketplace_review_partner_application(uuid,boolean,text) from public,anon;
grant execute on function public.marketplace_partner_applications(),public.marketplace_review_partner_application(uuid,boolean,text) to authenticated;
commit;
