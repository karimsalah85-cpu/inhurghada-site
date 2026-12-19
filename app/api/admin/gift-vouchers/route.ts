import { NextRequest } from "next/server";
import { hasValidRequestOrigin } from "@/lib/request-origin";
import { financeAuthorization, financeJson, isUuid } from "@/lib/finance/api";
import { createRequiredAdminClient } from "@/utils/supabase/admin";
import { sendBookingEmail } from "@/lib/booking-service";
import { createGiftCardPdf } from "@/lib/gift-pdf";
import { buildGiftIssuedEmail } from "@/lib/gift-messages";
import { giftExpiry, giftPaidMethods, newGiftCode, type GiftVoucher } from "@/lib/gift-vouchers";

const datePattern = /^\d{4}-\d{2}-\d{2}$/;

/** Gift vouchers with their booking reference, newest first. */
export async function GET() {
  const { user, allowed } = await financeAuthorization("view_finance");
  if (!user) return financeJson({ error: "Sign in required." }, 401);
  if (!allowed) return financeJson({ error: "Finance access required." }, 403);
  const { data, error } = await createRequiredAdminClient().from("gift_vouchers")
    .select("*, booking:bookings(reference, status, date)").order("created_at", { ascending: false }).limit(301);
  if (error) return financeJson({ error: "Gift vouchers are unavailable. Check that the database migration is installed." }, 503);
  return financeJson({ vouchers: data.slice(0, 300), truncated: data.length > 300 });
}

async function emailGiftCard(voucher: GiftVoucher) {
  const pdf = await createGiftCardPdf(voucher);
  const message = buildGiftIssuedEmail(voucher);
  return sendBookingEmail(voucher.buyer_email, message.subject, message.html, { filename: `daily-red-sea-gift-card-${voucher.code}.pdf`, content: pdf }, { bcc: true });
}

/**
 * Staff actions:
 * - issue: payment received off-site; records method, date and reference, creates the code and emails the gift card.
 * - resend: emails the gift card again.
 * - void: cancels an unused voucher (for example a refund within 14 days).
 * - reopen: makes a voucher usable again after its booking was cancelled; the
 *   gift deposit on that booking is reversed in the finance ledger first.
 */
export async function PATCH(request: NextRequest) {
  if (!hasValidRequestOrigin(request)) return financeJson({ error: "Invalid origin." }, 403);
  if (process.env.VERCEL_ENV === "preview") return financeJson({ error: "Changes are disabled in preview." }, 503);
  const { supabase, user, allowed } = await financeAuthorization("manage_finance");
  if (!user) return financeJson({ error: "Sign in required." }, 401);
  if (!allowed) return financeJson({ error: "Finance management access required." }, 403);
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.id !== "string" || !isUuid(body.id)) return financeJson({ error: "Choose a gift voucher." }, 400);
  const admin = createRequiredAdminClient();
  const { data: current, error: loadError } = await admin.from("gift_vouchers").select("*, booking:bookings(reference, status)").eq("id", body.id).maybeSingle();
  if (loadError || !current) return financeJson({ error: "Gift voucher not found." }, 404);
  const voucher = current as GiftVoucher & { booking: { reference: string; status: string } | null };
  const audit = (summary: string, after: unknown) => supabase.rpc("record_admin_audit", { action_name: "update", resource_name: "gift_vouchers", resource_identifier: voucher.id, summary_text: summary, after_value: after });

  if (body.action === "issue") {
    if (voucher.status !== "requested") return financeJson({ error: "Only a requested gift can be issued." }, 409);
    const method = body.paidMethod as (typeof giftPaidMethods)[number];
    if (!giftPaidMethods.includes(method)) return financeJson({ error: "Choose how the buyer paid." }, 400);
    const paidOn = typeof body.paidOn === "string" && datePattern.test(body.paidOn) ? body.paidOn : "";
    if (!paidOn || paidOn > new Date().toISOString().slice(0, 10)) return financeJson({ error: "Enter the payment date (not in the future)." }, 400);
    const reference = typeof body.paidReference === "string" ? body.paidReference.trim().slice(0, 120) : "";
    let issued: GiftVoucher | null = null;
    for (let attempt = 0; attempt < 3 && !issued; attempt += 1) {
      const { data, error } = await admin.from("gift_vouchers").update({
        status: "active", code: newGiftCode(), paid_method: method, paid_on: paidOn, paid_reference: reference || null,
        expires_on: giftExpiry(paidOn), issued_at: new Date().toISOString(), issued_by_email: user.email ?? null,
      }).eq("id", voucher.id).eq("status", "requested").select("*").maybeSingle();
      if (data) issued = data as GiftVoucher;
      else if (error?.code !== "23505") return financeJson({ error: error ? "Could not issue the gift voucher." : "This gift was changed by someone else. Reload and try again." }, 409);
    }
    if (!issued) return financeJson({ error: "Could not issue the gift voucher." }, 409);
    await audit(`Issued gift voucher ${issued.code} (${issued.request_no}), paid by ${method}`, issued);
    const sent = await emailGiftCard(issued).catch(() => ({ success: false }));
    return financeJson({ voucher: issued, emailSent: Boolean(sent?.success) });
  }

  if (body.action === "resend") {
    if (voucher.status !== "active") return financeJson({ error: "Only an active gift card can be sent." }, 409);
    const sent = await emailGiftCard(voucher).catch(() => ({ success: false }));
    return financeJson({ voucher, emailSent: Boolean(sent?.success) });
  }

  if (body.action === "void") {
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
    if (reason.length < 3) return financeJson({ error: "Enter a reason." }, 400);
    if (voucher.status !== "requested" && voucher.status !== "active") return financeJson({ error: "Only an unused gift can be voided." }, 409);
    const { data, error } = await admin.from("gift_vouchers").update({ status: "void", voided_at: new Date().toISOString(), void_reason: reason })
      .eq("id", voucher.id).eq("status", voucher.status).select("*").maybeSingle();
    if (error || !data) return financeJson({ error: "Could not void the gift voucher." }, 409);
    await audit(`Voided gift voucher ${voucher.code ?? voucher.request_no}: ${reason}`, data);
    return financeJson({ voucher: data });
  }

  if (body.action === "reopen") {
    if (voucher.status !== "redeemed" || !voucher.guest_payment_id) return financeJson({ error: "Only a used gift can be reopened." }, 409);
    if (voucher.booking?.status !== "cancelled") return financeJson({ error: "Cancel the booking first, then reopen the gift." }, 409);
    // Runs as the signed-in staff member, so the finance permission and audit trail apply.
    const { error: reverseError } = await supabase.rpc("finance_reverse_guest_payment", { p_entry_id: voucher.guest_payment_id, p_note: `Gift voucher ${voucher.code} reopened after cancellation of ${voucher.booking.reference}` });
    if (reverseError && !/already been reversed/i.test(reverseError.message)) return financeJson({ error: reverseError.message }, 409);
    const { data, error } = await admin.from("gift_vouchers").update({ status: "active", booking_id: null, guest_payment_id: null, redeemed_amount: null, redeemed_at: null })
      .eq("id", voucher.id).eq("status", "redeemed").select("*").maybeSingle();
    if (error || !data) return financeJson({ error: "Could not reopen the gift voucher." }, 409);
    await audit(`Reopened gift voucher ${voucher.code} after cancellation of ${voucher.booking.reference}`, data);
    return financeJson({ voucher: data });
  }

  return financeJson({ error: "Unknown action." }, 400);
}
