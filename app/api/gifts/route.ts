import { NextRequest, NextResponse } from "next/server";
import { getLiveTours } from "@/lib/live-content";
import { localizeTour } from "@/lib/tour-localization";
import { createRequiredAdminClient } from "@/utils/supabase/admin";
import { rateLimitShared } from "@/lib/rate-limit";
import { hasValidRequestOrigin } from "@/lib/request-origin";
import { sendBookingEmail, sendWhatsAppMessage } from "@/lib/booking-service";
import { whatsappNumber } from "@/lib/contact";
import { buildOfficeNoticeEmail } from "@/lib/email/messages";
import { buildGiftRequestEmail, buildGiftTeamNotice } from "@/lib/gift-messages";
import { giftEligible, giftValue, newGiftRequestNo, validateGiftRequest, type GiftVoucher } from "@/lib/gift-vouchers";

const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

/** Public gift request: saves it as "requested" and tells the team, who send payment details on WhatsApp. */
export async function POST(request: NextRequest) {
  if (!hasValidRequestOrigin(request)) return json({ error: "Invalid origin." }, 403);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const limit = await rateLimitShared(`gift-request:${ip}`, 5, 60 * 60 * 1000);
  if (!limit.allowed) return json({ error: "Too many requests. Please try again later or contact us on WhatsApp." }, 429);
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const validation = validateGiftRequest(body);
  if (!validation.data) return json({ error: validation.error }, 400);
  const input = validation.data;

  const tour = (await getLiveTours()).find((item) => item.slug === input.tourSlug);
  if (!tour || !giftEligible(tour)) return json({ error: "This trip cannot be bought as a gift yet." }, 400);
  const amount = giftValue(tour, input.adults);
  const localized = localizeTour(tour, input.locale);

  let supabase: ReturnType<typeof createRequiredAdminClient>;
  try { supabase = createRequiredAdminClient(); } catch { return json({ error: "Gift requests are temporarily unavailable." }, 503); }
  let saved: GiftVoucher | null = null;
  for (let attempt = 0; attempt < 3 && !saved; attempt += 1) {
    const { data, error } = await supabase.from("gift_vouchers").insert({
      request_no: newGiftRequestNo(), tour_slug: tour.slug, tour_title: localized.title || tour.title, adults: input.adults,
      amount, currency: tour.currency || "USD", locale: input.locale, buyer_name: input.buyerName, buyer_email: input.buyerEmail,
      buyer_phone: input.buyerPhone, recipient_name: input.recipientName, message: input.message, payment_preference: input.paymentPreference,
    }).select("*").single();
    if (data) saved = data as GiftVoucher;
    else if (error?.code !== "23505") { console.error("Gift request failed", { code: error?.code }); return json({ error: "Gift requests are temporarily unavailable." }, 503); }
  }
  if (!saved) return json({ error: "Gift requests are temporarily unavailable." }, 503);

  const notice = buildGiftTeamNotice(saved);
  const office = buildOfficeNoticeEmail({ subject: `Gift voucher request ${saved.request_no}`, lines: notice.split("\n") });
  const buyer = buildGiftRequestEmail(saved);
  const contactEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "info@dailyredsea.com";
  await Promise.allSettled([
    sendWhatsAppMessage(whatsappNumber, notice),
    sendBookingEmail(contactEmail, office.subject, office.html),
    sendBookingEmail(saved.buyer_email, buyer.subject, buyer.html),
  ]);
  return json({ success: true, requestNo: saved.request_no, amount: saved.amount, currency: saved.currency });
}
