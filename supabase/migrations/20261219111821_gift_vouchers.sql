-- Gift vouchers (phase 1): a buyer requests a gift for a specific trip and
-- number of adults, pays the team off-site (InstaPay, PayPal, bank transfer),
-- and staff issue a single-use code. The recipient enters the code when
-- booking; the buyer's payment is then recorded as a deposit on the
-- recipient's booking (method, date and reference of the original payment),
-- so revenue and balances stay correct. Unused active vouchers are money owed
-- in trips.

create table public.gift_vouchers (
  id uuid primary key default gen_random_uuid(),
  request_no text not null unique check (request_no ~ '^GV-[0-9]{8}-[A-Z0-9]{4}$'),
  code text unique check (code is null or code ~ '^GIFT-[A-Z0-9]{4}-[A-Z0-9]{4}$'),
  status text not null default 'requested' check (status in ('requested', 'active', 'redeemed', 'void')),
  tour_slug text not null check (tour_slug ~ '^[a-z0-9-]{1,100}$'),
  tour_title text not null check (length(tour_title) between 1 and 200),
  adults integer not null check (adults between 1 and 30),
  amount numeric(12,2) not null check (amount > 0),
  currency text not null check (currency in ('USD', 'EUR', 'SAR')),
  locale text not null default 'en' check (locale in ('en', 'ar', 'de', 'ru', 'pl', 'zh', 'it')),
  buyer_name text not null check (length(trim(buyer_name)) between 2 and 120),
  buyer_email text not null check (length(buyer_email) between 5 and 254),
  buyer_phone text not null check (length(buyer_phone) between 6 and 32),
  recipient_name text not null check (length(trim(recipient_name)) between 1 and 120),
  message text check (message is null or length(message) <= 500),
  payment_preference text not null check (payment_preference in ('instapay', 'paypal', 'bank_transfer')),
  paid_method public.finance_payment_method check (paid_method is null or paid_method not in ('credit_note', 'cash')),
  paid_on date,
  paid_reference text check (paid_reference is null or length(paid_reference) <= 120),
  expires_on date,
  issued_at timestamptz,
  issued_by_email text,
  booking_id uuid references public.bookings(id) on delete restrict,
  guest_payment_id uuid references public.guest_payments(id) on delete restrict,
  redeemed_amount numeric(12,2) check (redeemed_amount is null or redeemed_amount > 0),
  redeemed_at timestamptz,
  void_reason text check (void_reason is null or length(trim(void_reason)) between 3 and 500),
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  check (status = 'requested' or code is not null or status = 'void'),
  check (status not in ('active', 'redeemed') or (paid_method is not null and paid_on is not null and expires_on is not null and issued_at is not null)),
  check ((status = 'redeemed') = (booking_id is not null and guest_payment_id is not null and redeemed_amount is not null)),
  check ((status = 'void') = (voided_at is not null and void_reason is not null))
);
create index gift_vouchers_status_idx on public.gift_vouchers (status, created_at desc);
create index gift_vouchers_booking_idx on public.gift_vouchers (booking_id) where booking_id is not null;
alter table public.gift_vouchers enable row level security;
revoke all on public.gift_vouchers from public, anon, authenticated;
grant all on public.gift_vouchers to service_role;

-- Redeems an active voucher against a saved booking in the caller's
-- transaction. Idempotent for the same booking (booking replays).
create function public.redeem_gift_voucher_for_booking(p_code text, p_booking_id uuid)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v public.gift_vouchers;
  b public.bookings;
  v_applied numeric(12,2);
  v_payment uuid;
begin
  select * into v from public.gift_vouchers where code = upper(trim(p_code)) for update;
  if not found then raise exception 'This gift voucher code is not valid.' using errcode = 'P0001'; end if;
  if v.status = 'redeemed' and v.booking_id = p_booking_id then
    return jsonb_build_object('code', v.code, 'amount', v.redeemed_amount, 'currency', v.currency, 'replayed', true);
  end if;
  if v.status <> 'active' then raise exception 'This gift voucher has already been used or is not active.' using errcode = 'P0001'; end if;
  if v.expires_on < current_date then raise exception 'This gift voucher has expired.' using errcode = 'P0001'; end if;
  select * into b from public.bookings where id = p_booking_id for update;
  if not found then raise exception 'Booking not found.' using errcode = 'P0002'; end if;
  if b.tour_slug is distinct from v.tour_slug then raise exception 'This gift voucher is for a different trip.' using errcode = 'P0001'; end if;
  if upper(b.currency) <> v.currency then raise exception 'This gift voucher is in a different currency.' using errcode = 'P0001'; end if;
  v_applied := least(v.amount, b.amount);
  if v_applied is null or v_applied <= 0 then raise exception 'This gift voucher cannot be used for this booking.' using errcode = 'P0001'; end if;

  insert into public.guest_payments (idempotency_key, booking_id, kind, method, amount, currency, booking_currency,
    applied_amount, applied_rate, paid_on, reference, note)
  values (gen_random_uuid(), b.id, 'deposit', v.paid_method, v_applied, v.currency::public.finance_currency,
    upper(b.currency)::public.finance_currency, v_applied, 1, v.paid_on, v.code,
    left(format('Gift voucher %s paid by %s%s', v.request_no, v.buyer_name, coalesce(' · ' || v.paid_reference, '')), 1000))
  returning id into v_payment;

  update public.gift_vouchers
    set status = 'redeemed', booking_id = b.id, guest_payment_id = v_payment, redeemed_amount = v_applied, redeemed_at = now()
    where id = v.id;
  return jsonb_build_object('code', v.code, 'amount', v_applied, 'currency', v.currency, 'voucher_value', v.amount, 'replayed', false);
end $$;
revoke all on function public.redeem_gift_voucher_for_booking(text, uuid) from public, anon, authenticated;
grant execute on function public.redeem_gift_voucher_for_booking(text, uuid) to service_role;

-- Same reservation as reserve_booking_with_referral, plus an optional gift
-- voucher redeemed in the same transaction: if the voucher cannot be used,
-- the booking is not saved either.
create function public.reserve_booking_with_gift(
  p_pricing_snapshot jsonb,
  p_idempotency_key uuid, p_request_hash text, p_reference text,
  p_type text, p_customer_name text, p_customer_email text, p_phone text,
  p_tour_name text, p_tour_slug text, p_date date, p_start_time time,
  p_guests integer, p_adults integer, p_youth integer, p_infants integer,
  p_hotel text, p_notes text, p_amount numeric, p_currency text, p_locale text,
  p_items jsonb default null,
  p_promo_code text default null,
  p_referral_code text default null,
  p_redeem_units integer default 0,
  p_gift_code text default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  result jsonb;
  v_booking uuid;
begin
  result := public.reserve_booking_with_referral(p_pricing_snapshot, p_idempotency_key, p_request_hash, p_reference,
    p_type, p_customer_name, p_customer_email, p_phone, p_tour_name, p_tour_slug, p_date, p_start_time,
    p_guests, p_adults, p_youth, p_infants, p_hotel, p_notes, p_amount, p_currency, p_locale,
    p_items, p_promo_code, p_referral_code, p_redeem_units);
  if nullif(trim(coalesce(p_gift_code, '')), '') is null then return result; end if;
  v_booking := (result -> 'booking' ->> 'id')::uuid;
  if v_booking is null then raise exception 'The booking could not be saved.' using errcode = 'P0001'; end if;
  return result || jsonb_build_object('gift', public.redeem_gift_voucher_for_booking(p_gift_code, v_booking));
end $$;
revoke all on function public.reserve_booking_with_gift(jsonb,uuid,text,text,text,text,text,text,text,text,date,time,integer,integer,integer,integer,text,text,numeric,text,text,jsonb,text,text,integer,text) from public, anon, authenticated;
grant execute on function public.reserve_booking_with_gift(jsonb,uuid,text,text,text,text,text,text,text,text,date,time,integer,integer,integer,integer,text,text,numeric,text,text,jsonb,text,text,integer,text) to service_role;
