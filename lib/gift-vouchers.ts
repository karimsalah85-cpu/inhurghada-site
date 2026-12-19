import type { Tour } from "@/data/tours";
import { isLocale, type Locale } from "@/lib/i18n";
import { validatePhoneNumber } from "@/lib/phone";

// Gift vouchers, phase 1: a gift is a specific trip for a number of adults,
// paid to the team off-site and issued as a single-use code. See
// supabase/migrations/20261219111821_gift_vouchers.sql.

export type GiftStatus = "requested" | "active" | "redeemed" | "void";
export type GiftPaymentPreference = "instapay" | "paypal" | "bank_transfer";
export const giftPaymentPreferences: GiftPaymentPreference[] = ["instapay", "paypal", "bank_transfer"];
export const giftPaidMethods = ["instapay", "paypal", "bank_transfer", "vodafone_cash", "card", "other"] as const;
export type GiftPaidMethod = (typeof giftPaidMethods)[number];

export type GiftVoucher = {
  id: string; request_no: string; code: string | null; status: GiftStatus;
  tour_slug: string; tour_title: string; adults: number; amount: number | string; currency: string; locale: Locale;
  buyer_name: string; buyer_email: string; buyer_phone: string; recipient_name: string; message: string | null;
  payment_preference: GiftPaymentPreference; paid_method: GiftPaidMethod | null; paid_on: string | null; paid_reference: string | null;
  expires_on: string | null; issued_at: string | null; issued_by_email: string | null;
  booking_id: string | null; guest_payment_id: string | null; redeemed_amount: number | string | null; redeemed_at: string | null;
  void_reason: string | null; voided_at: string | null; created_at: string;
};

/** Validity of an issued voucher, from the payment date. */
export const GIFT_VALID_MONTHS = 12;
const TRANSFER_SLUGS = new Set(["hurghada-airport-transfer", "senzo-transfer"]);
// No 0/O/1/I so codes survive being read aloud or typed from a printout.
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// 32 symbols divide 256 evenly, so a random byte modulo 32 is unbiased.
const randomChars = (length: number) => Array.from(crypto.getRandomValues(new Uint8Array(length)), (byte) => CODE_ALPHABET[byte % CODE_ALPHABET.length]).join("");
export const newGiftCode = () => `GIFT-${randomChars(4)}-${randomChars(4)}`;
export const newGiftRequestNo = (now = new Date()) => `GV-${now.toISOString().slice(0, 10).replaceAll("-", "")}-${randomChars(4)}`;
export const isGiftCode = (value: unknown): value is string => typeof value === "string" && /^GIFT-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(value.trim().toUpperCase());

/** Trips a gift can be bought for: bookable now, one simple per-adult price (no transfers, boats, packages or group tiers). */
export function giftEligible(tour: Tour) {
  return tour.bookingMode !== "inquiry"
    && (tour.listingStatus ?? "active") === "active"
    && !TRANSFER_SLUGS.has(tour.slug)
    && !tour.boatOptions?.length
    && !tour.additionalPackages?.length
    && !tour.groupPricing?.length
    && tour.pricingMode !== "per-booking"
    && giftAdultPrice(tour) > 0;
}

export function giftAdultPrice(tour: Pick<Tour, "participantPricing" | "price">) {
  const price = Number(tour.participantPricing?.adults ?? tour.price);
  return Number.isFinite(price) ? Math.round(price * 100) / 100 : 0;
}

export function giftValue(tour: Tour, adults: number) {
  return Math.round(giftAdultPrice(tour) * adults * 100) / 100;
}

export function giftExpiry(paidOn: string, months = GIFT_VALID_MONTHS) {
  const date = new Date(`${paidOn}T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 10);
}

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

export type GiftRequestInput = {
  tourSlug: string; adults: number; locale: Locale; buyerName: string; buyerEmail: string; buyerPhone: string;
  recipientName: string; message: string | null; paymentPreference: GiftPaymentPreference;
};

/** Validates the public gift request form. Messages are shown to the buyer. */
export function validateGiftRequest(raw: unknown): { data: GiftRequestInput; error?: undefined } | { data?: undefined; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "Invalid request." };
  const body = raw as Record<string, unknown>;
  const tourSlug = text(body.tourSlug, 100);
  if (!/^[a-z0-9-]{1,100}$/.test(tourSlug)) return { error: "Choose a trip." };
  const adults = Number(body.adults);
  if (!Number.isInteger(adults) || adults < 1 || adults > 30) return { error: "Choose between 1 and 30 adults." };
  const buyerName = text(body.buyerName, 120);
  if (buyerName.length < 2) return { error: "Enter your name." };
  const buyerEmail = text(body.buyerEmail, 254).toLowerCase();
  if (!emailPattern.test(buyerEmail)) return { error: "Enter a valid email address." };
  const phone = validatePhoneNumber(body.buyerPhone);
  if (!phone.valid) return { error: phone.message };
  const recipientName = text(body.recipientName, 120);
  if (!recipientName) return { error: "Enter the name of the person receiving the gift." };
  const message = typeof body.message === "string" ? body.message.trim().slice(0, 500) : "";
  const paymentPreference = body.paymentPreference as GiftPaymentPreference;
  if (!giftPaymentPreferences.includes(paymentPreference)) return { error: "Choose how you would like to pay." };
  const locale = typeof body.locale === "string" && isLocale(body.locale) ? body.locale : "en";
  return { data: { tourSlug, adults, locale, buyerName, buyerEmail, buyerPhone: phone.e164, recipientName, message: message || null, paymentPreference } };
}

export type GiftQuote = { code: string; subtotal: number; discount: number; total: number; currency: string; kind: "gift"; voucherValue: number };

/**
 * Checkout preview of a gift voucher. The database repeats every check under a
 * row lock when the booking is saved. The voucher is a prepayment, shown like a
 * discount here so the guest sees what is left to pay on arrival.
 */
export function quoteGift(voucher: Pick<GiftVoucher, "code" | "status" | "expires_on" | "tour_slug" | "currency" | "amount">, subtotal: number, currency: string, tourSlug: string, today = new Date().toISOString().slice(0, 10)): GiftQuote {
  if (!voucher.code || voucher.status !== "active") throw new Error("This gift voucher has already been used or is not active.");
  if (voucher.expires_on && voucher.expires_on < today) throw new Error("This gift voucher has expired.");
  if (voucher.tour_slug !== tourSlug) throw new Error("This gift voucher is for a different trip.");
  if (voucher.currency !== currency.toUpperCase()) throw new Error("This gift voucher is in a different currency.");
  const value = Number(voucher.amount);
  const applied = Math.min(value, subtotal);
  if (!(applied > 0)) throw new Error("This gift voucher cannot be used for this booking.");
  return { code: voucher.code, subtotal, discount: applied, total: Math.round((subtotal - applied) * 100) / 100, currency: currency.toUpperCase(), kind: "gift", voucherValue: value };
}
