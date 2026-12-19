import {after} from "next/server";
import {marketplaceEnabled} from "@/lib/marketplace";
import {deliverMarketplaceNotifications} from "@/lib/marketplace-notifications";
import { NextRequest, NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  addBooking,
  buildBookingMessage,
  buildWhatsAppLink,
  findBooking,
  sendBookingEmail,
  sendWhatsAppMessage,
} from "@/lib/booking-service";
import { createInvoicePdf } from "@/lib/invoice-service";
import { isGiftCode } from "@/lib/gift-vouchers";
import { renderQrCodePng } from "@/lib/pdf/qrcode";
import { maxTicketTrips, ticketUrl } from "@/lib/ticket-token";
import type { EmailAttachment } from "@/lib/booking-service";
import { rateLimitShared } from "@/lib/rate-limit";
import { validateBookingInput } from "@/lib/booking-validation";
import { calculateBookingPrice } from "@/lib/booking-pricing";
import { bookingTripDates, loadDatePrices } from "@/lib/date-pricing-load";
import { createAdminClient } from "@/utils/supabase/admin";
import { whatsappNumber } from "@/lib/contact";
import { createRequiredAdminClient } from "@/utils/supabase/admin";
import { getCustomerVisibleAssignment } from "@/lib/booking-assignment";
import { bookingRequestHash } from "@/lib/booking-idempotency";
import { bookingLocale, buildCustomerConfirmationEmail } from "@/lib/booking-communications-i18n";
import { buildOperatorBookingEmail } from "@/lib/email/messages";
import { getLiveTours } from "@/lib/live-content";
import { localizeTour } from "@/lib/tour-localization";
import { calculateTransferQuote, type TransferQuote } from "@/lib/transfer-quote";
import type { ParsedTransferRequest } from "@/lib/transfer-request";
import { referralCustomerKey } from "@/lib/referral";
import { verifyRedemptionToken } from "@/lib/referral-server";

function bookingJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "private, no-store");
  return NextResponse.json(body, { ...init, headers });
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const reference = searchParams.get("reference")?.trim();
  const email = searchParams.get("email")?.trim();

  if (!reference || !email) {
    return bookingJson({ success: false, error: "Your booking reference and email are required." }, { status: 400 });
  }

  // Reference + email is the only credential for a booking lookup, so cap guesses per IP.
  const lookupAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const lookupLimit = await rateLimitShared(`booking-lookup:${lookupAddress}`, 20, 15 * 60 * 1000);
  if (!lookupLimit.allowed) return bookingJson({ success: false, error: "Too many lookups. Please try again shortly." }, { status: 429, headers: { "Retry-After": String(lookupLimit.retryAfterSeconds) } });

  const database = createAdminClient();
  if (database) {
    const { data } = await database.from("bookings").select("id, reference, customer_name, customer_email, phone, tour_name, date, guests, hotel, notes, amount, currency, status, created_at").eq("reference", reference).eq("customer_email", email.toLowerCase()).maybeSingle();
    if (data) {
      const assignment = await getCustomerVisibleAssignment(database, data.id);
      return bookingJson({ success: true, booking: {
      reference: data.reference, type: "tour", customerName: data.customer_name, customerEmail: data.customer_email,
      phone: data.phone, tourName: data.tour_name, date: data.date, guests: String(data.guests || 0), hotel: data.hotel,
      message: data.notes, amount: Number(data.amount || 0), currency: data.currency, status: data.status, createdAt: data.created_at, ...assignment,
    } });
    }
  }

  const booking = findBooking(reference);

  if (!booking || booking.customerEmail?.trim().toLowerCase() !== email.toLowerCase()) {
    return bookingJson({ success: false, error: "Booking not found." }, { status: 404 });
  }

  return bookingJson({ success: true, booking });
}

export async function POST(request: NextRequest) {
  try {
    const clientAddress = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const limit = await rateLimitShared(`booking:${clientAddress}`);
    if (!limit.allowed) return bookingJson({ success: false, error: "Too many booking attempts. Please try again shortly." }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } });

    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== request.nextUrl.host) {
      return bookingJson({ success: false, error: "Invalid booking origin." }, { status: 403 });
    }

    const rawBody = await request.json();
    const validation = validateBookingInput(rawBody);
    if (validation.spam) return bookingJson({ success: true });
    if (!validation.data) return bookingJson({ success: false, error: validation.error }, { status: 400 });
    const body = validation.data;
    // Redemption of a customer's own earned referral rewards requires proof of email/phone
    // ownership (an OTP verified just before checkout); never trust a client-supplied flag alone.
    const referralCustomer = referralCustomerKey(body.customerEmail, body.phone);
    const referralVerificationToken = typeof (rawBody as Record<string, unknown>)?.referralVerificationToken === "string"
      ? (rawBody as Record<string, unknown>).referralVerificationToken as string
      : undefined;
    const redeemReferralUnits = body.redeemReferralUnits > 0 && referralCustomer && verifyRedemptionToken(referralVerificationToken, referralCustomer)
      ? body.redeemReferralUnits
      : 0;
    if (body.redeemReferralUnits > 0 && !redeemReferralUnits) return bookingJson({ success: false, error: "Verify your booking email again before using referral rewards." }, { status: 401 });
    const bookingType = body.type;
    const { customerName, phone, customerEmail, hotel } = body;
    const tours = await getLiveTours();
    const supabase = createRequiredAdminClient();
    // Dates with their own price in Availability & pricing are charged at that price.
    const datePrices = await loadDatePrices(supabase, bookingTripDates(body, tours));
    if (datePrices.error) return bookingJson({ success: false, error: datePrices.error }, { status: 503 });
    const pricing = calculateBookingPrice(body, tours, datePrices.lookup);
    if (!pricing.data) return bookingJson({ success: false, error: pricing.error }, { status: 400 });
    const { amount: calculatedAmount, guests: guestCount, guestSummary, tourName, price, currency } = pricing.data;
    const tripItems = "items" in pricing.data ? pricing.data.items : undefined;
    const currencySymbol = currency === "EUR" ? "€" : currency === "SAR" ? "SAR " : "$";
    const locale = bookingLocale(body.locale);
    const sourceTour = body.tourSlug ? tours.find((tour) => tour.slug === body.tourSlug) : undefined;
    const localizedTour = sourceTour ? localizeTour(sourceTour, locale) : undefined;
    const transferQuote = body.transfer ? calculateTransferQuote(body.transfer.quoteInput) : undefined;
    const transferSummary = body.transfer ? buildTransferSummary(body.transfer, transferQuote, guestSummary, price) : undefined;
    const localizedGuestSummary = bookingType === "tour"
      ? formatTravelerSummary(body.adults, body.youth, body.infants, locale)
      : body.transfer
      ? guestSummary
      : formatPassengerSummary(body.passengers, locale);
    const pickupOrMeetingPoint = hotel || localizedTour?.departureMarina || localizedTour?.location || "";
    const localizedItemName = bookingType === "transfer"
      ? (body.transfer ? tourName : localizedTransferName(body.service, locale))
      : body.tourSlug === "multi-trip"
        ? localizedMultiTripName(locale)
        : localizedTour?.title || tourName;
    const localizedTripLines = tripItems?.map((item, index) => {
      const source = tours.find((tour) => tour.slug === body.cartItems[index]?.tourSlug);
      const title = source ? localizeTour(source, locale).title : item.tourName;
      return `${index + 1}. ${title} - ${item.date} - ${currencySymbol}${item.amount.toFixed(2)}`;
    });
    const tripSummary = tripItems?.map((item, index) => `${index + 1}. ${item.tourName}\nDate: ${item.date}\nTime: ${item.time}\nTravelers: ${item.guestSummary}\nTrip total: ${currencySymbol}${item.amount.toFixed(2)}`).join("\n\n");
    const excursionTransfers = tripItems
      ? tripItems.map((item, index) => item.transferNote ? `${index + 1}. ${item.tourName} (${item.date}): ${item.transferNote}` : "").filter(Boolean).join("\n")
      : "transferNote" in pricing.data ? pricing.data.transferNote : "";
    // Keep the historical trip prefix parseable; supplementary details follow Customer note:.
    const supplementaryNotes = [body.message, excursionTransfers].filter(Boolean).join("\n\n");
    let bookingNotes = [transferSummary, tripSummary, supplementaryNotes ? `Customer note: ${supplementaryNotes}` : ""].filter(Boolean).join("\n\n");
    const bookingEmail = process.env.NEXT_PUBLIC_CONTACT_EMAIL || "info@dailyredsea.com";
    const bookingWhatsApp = whatsappNumber;

    const proposedReference = `${bookingType === "transfer" ? "DRS-T" : "DRS"}-${new Date().toISOString().slice(0, 10).replaceAll("-", "")}-${randomBytes(3).toString("hex").toUpperCase()}`;
    const { idempotencyKey, ...materialRequest } = body;
    const requestHash = bookingRequestHash(materialRequest);
    // A gift voucher code goes in the same box as a promo code; it is redeemed as a prepayment in the same transaction.
    const giftCode = isGiftCode(body.promoCode) ? body.promoCode.trim().toUpperCase() : null;
    const reservationArgs = {
      p_pricing_snapshot: pricing.data.pricingSnapshot,
      p_promo_code: giftCode ? null : body.promoCode || null,
      p_referral_code: body.referralCode || null,
      p_redeem_units: redeemReferralUnits,
      p_idempotency_key: idempotencyKey,
      p_request_hash: requestHash,
      p_reference: proposedReference,
      p_type: bookingType,
      p_customer_name: customerName,
      p_customer_email: customerEmail,
      p_phone: phone,
      p_tour_name: tourName,
      p_tour_slug: body.tourSlug || (bookingType === "transfer" ? (body.transfer ? "hurghada-airport-transfer" : body.service) : ""),
      p_date: body.date,
      p_start_time: body.time || null,
      p_guests: guestCount,
      p_adults: bookingType === "tour" ? body.adults : body.transfer ? body.transfer.adults : 0,
      p_youth: bookingType === "tour" ? body.youth : body.transfer ? body.transfer.children : 0,
      p_infants: bookingType === "tour" ? body.infants : body.transfer ? body.transfer.infants : 0,
      p_hotel: hotel,
      p_notes: bookingNotes || null,
      p_amount: calculatedAmount,
      p_currency: currency,
      p_locale: body.locale,
      p_items: body.tourSlug === "multi-trip" ? body.cartItems.map((item) => ({ tour_slug: item.tourSlug, date: item.date, time: item.time, places: item.adults + item.youth + item.infants })) : null,
    };
    // reserve_booking_with_gift runs reserve_booking_with_referral and redeems the voucher in the same transaction.
    const { data: reservation, error: bookingError } = giftCode
      ? await supabase.rpc("reserve_booking_with_gift", { ...reservationArgs, p_gift_code: giftCode })
      : await supabase.rpc("reserve_booking_with_referral", reservationArgs);
    if (bookingError) {
      console.error("Booking database save failed", bookingError);
      const conflictMessage = /different booking details/i.test(bookingError.message || "") ? bookingError.message : null;
      const capacityMessage = /promo code|gift voucher|sold out|places remain|capacity|unavailable/i.test(bookingError.message || "") ? bookingError.message : null;
      return bookingJson({ success: false, error: conflictMessage || capacityMessage || "We could not save your booking. Please try again or contact us on WhatsApp." }, { status: conflictMessage ? 409 : capacityMessage ? 409 : 503 });
    }
    const persisted = reservation as { booking?: { id?: string; reference?: string; amount?: number | string; promo_code?: string; discount_amount?: number | string; trip_id?: string; referral_code?: string; referral_discount_percent?: number | string; referral_discount_amount?: number | string; referral_reward_units_redeemed?: number; referral_status?: string }; replayed?: boolean } | null;
    if(await marketplaceEnabled(supabase))after(()=>deliverMarketplaceNotifications().catch(()=>console.error("Supplier delivery deferred")));
    const bookingId = persisted?.booking?.id;
    const reference = persisted?.booking?.reference;
    if (!bookingId || !reference) return bookingJson({ success: false, error: "We could not confirm the saved booking." }, { status: 503 });
    const amount = Number(persisted.booking?.amount ?? calculatedAmount);
    const giftRedemption = (reservation as { gift?: { code?: string; amount?: number | string } } | null)?.gift;
    const gift = giftRedemption?.code && Number(giftRedemption.amount) > 0 ? { code: giftRedemption.code, amount: Math.min(Number(giftRedemption.amount), amount) } : undefined;
    const dueOnArrival = Math.max(0, amount - (gift?.amount ?? 0));
    const settledPrice = gift
      ? `${currencySymbol}${amount.toFixed(2)} total · ${currencySymbol}${gift.amount.toFixed(2)} paid by gift voucher · ${currencySymbol}${dueOnArrival.toFixed(2)} on arrival`
      : `${currencySymbol}${amount.toFixed(2)} total`;
    const referralDiscountPercent = Number(persisted?.booking?.referral_discount_percent || 0);
    const referralDiscountAmount = Number(persisted?.booking?.referral_discount_amount || 0);
    bookingNotes = [
      bookingNotes,
      persisted?.booking?.trip_id ? `Trip ID: ${persisted.booking.trip_id}` : "",
      persisted?.booking?.promo_code ? `Promo code: ${persisted.booking.promo_code} · Discount: ${currencySymbol}${Number(persisted.booking.discount_amount || 0).toFixed(2)}` : "",
      referralDiscountPercent > 0 ? `Referral discount: ${referralDiscountPercent}% · ${currencySymbol}${referralDiscountAmount.toFixed(2)}` : "",
      gift ? `Gift voucher: ${gift.code} · Prepaid: ${currencySymbol}${gift.amount.toFixed(2)} · Cash on arrival: ${currencySymbol}${dueOnArrival.toFixed(2)}` : "",
    ].filter(Boolean).join("\n");
    const message = buildBookingMessage({
      reference,
      customerName,
      phone,
      tourName,
      location: body.location,
      duration: body.duration,
      price: settledPrice,
      date: body.date,
      guests: guestSummary,
      hotel,
      message: bookingNotes,
    });
    const operatorEmail = buildOperatorBookingEmail({
      bookingType,
      reference,
      customerName,
      phone,
      customerEmail,
      date: body.date,
      guests: guestSummary,
      hotel: body.hotel,
      tourName,
      message: bookingNotes,
    });
    const confirmationPdf = await createInvoicePdf({
      reference, issuedAt: new Date(), customerName, customerEmail, customerPhone: phone,
      itemName: localizedItemName,
      quantity: guestCount, travelerSummary: localizedGuestSummary, amount, currency: currency.toLowerCase(),
      paymentMethod: gift ? `Gift voucher ${gift.code} (${currencySymbol}${gift.amount.toFixed(2)} prepaid) · ${currencySymbol}${dueOnArrival.toFixed(2)} cash on arrival` : "Cash on arrival", date: body.date, time: body.time || extractBookingValue(String(body.message || ""), "Time"), hotel: pickupOrMeetingPoint,
      tripLines: localizedTripLines,
      locale: body.locale,
      tourSlug: body.tourSlug || undefined,
    });
    const confirmationAttachment = { filename: `daily-red-sea-booking-${reference}.pdf`, content: confirmationPdf };
    const ticketLabels = (tripItems?.length ? tripItems.map((item, index) => {
      const source = tours.find((tour) => tour.slug === body.cartItems[index]?.tourSlug);
      return `${source ? localizeTour(source, locale).title : item.tourName} · ${item.date}`;
    }) : [localizedItemName]).slice(0, maxTicketTrips);
    const customerTickets = await buildEmailTickets(reference, ticketLabels);

    const booking = findBooking(reference) || addBooking({
      reference,
      type: bookingType,
      customerName,
      phone,
      customerEmail: customerEmail || undefined,
      status: "submitted",
      createdAt: new Date().toISOString(),
      amount,
      currency: currency.toLowerCase(),
      tourName,
      location: body.location,
      duration: body.duration,
      price: settledPrice,
      date: body.date,
      guests: guestSummary,
      hotel,
      message: bookingNotes,
    });

    const [whatsappResult, bookingEmailResult, customerEmailResult] = await Promise.all([
      deliverBookingNotification(supabase, bookingId, "operator_whatsapp", () => sendWhatsAppMessage(bookingWhatsApp, message)),
      deliverBookingNotification(supabase, bookingId, "operator_email", () => sendBookingEmail(bookingEmail, operatorEmail.subject, operatorEmail.html, confirmationAttachment)),
      customerEmail
        ? deliverBookingNotification(supabase, bookingId, "customer_email", () => {
          const customerConfirmation = buildCustomerConfirmationEmail({
            locale, customerName, reference, itemName: localizedItemName, date: body.date,
            time: body.time || undefined, travelers: localizedGuestSummary,
            pickup: pickupOrMeetingPoint || undefined, amount, currency,
            tickets: customerTickets.tickets, gift,
            whatsappUrl: buildWhatsAppLink(bookingWhatsApp, `Daily Red Sea booking ${reference}`),
          });
          return sendBookingEmail(customerEmail, customerConfirmation.subject, customerConfirmation.html, [confirmationAttachment, ...customerTickets.attachments]);
        })
        : Promise.resolve({ success: false, reason: "no-customer-email" }),
    ]);

    return bookingJson({
      success: true,
      booking,
      reference,
      whatsappSent: whatsappResult.success,
      whatsappUrl: buildWhatsAppLink(bookingWhatsApp, message),
      emailSent: bookingEmailResult.success,
      customerEmailSent: customerEmailResult.success,
      bookingConfirmationPdf: confirmationPdf.toString("base64"),
      paymentUrl: null,
      paymentStatus: "cash-on-arrival",
      giftPaid: gift?.amount ?? 0,
      amountDueOnArrival: dueOnArrival,
      referralDiscountPercent,
      referralDiscountAmount,
      referralRewardUnitsRedeemed: Number(persisted?.booking?.referral_reward_units_redeemed || 0),
      referralCode: persisted?.booking?.referral_code || null,
    });
  } catch (error) {
    console.error("Booking submission failed", error);
    return bookingJson({ success: false, error: "Booking submission failed" }, { status: 500 });
  }
}

/** One signed ticket QR per trip, embedded inline (cid) so it shows without loading remote images. */
async function buildEmailTickets(reference: string, labels: string[]) {
  try {
    const tickets = await Promise.all(labels.map(async (label, index) => {
      const url = ticketUrl(reference, index);
      const cid = `ticket-${index + 1}@dailyredsea.com`;
      const attachment: EmailAttachment = { filename: `ticket-${index + 1}.png`, content: await renderQrCodePng(url, 264), cid, contentType: "image/png" };
      return { ticket: { label, url, imageSrc: `cid:${cid}` }, attachment };
    }));
    return { tickets: tickets.map((item) => item.ticket), attachments: tickets.map((item) => item.attachment) };
  } catch (error) {
    console.error("Ticket QR generation failed", error);
    return { tickets: [], attachments: [] };
  }
}

function formatTravelerSummary(adults: number, youth: number, infants: number, locale: string) {
  const counts = { adults, youth, infants };
  const labels = {
    en: ["adult", "youth", "infant"], de: ["Erwachsene", "Kinder", "Kleinkinder"],
    ru: ["взрослых", "детей", "младенцев"], ar: ["بالغ", "طفل", "رضيع"],
    pl: ["dorosłych", "dzieci", "niemowląt"], zh: ["位成人", "位儿童", "位婴儿"],
    it: ["adulti", "ragazzi", "neonati"],
  }[locale] ?? ["adult", "youth", "infant"];
  return (Object.values(counts) as number[])
    .map((count, index) => count > 0 ? `${count} ${labels[index]}${locale === "en" && count !== 1 && index !== 1 ? "s" : ""}` : "")
    .filter(Boolean)
    .join(" · ");
}

function formatPassengerSummary(passengers: number, locale: string) {
  const label = { en: "passenger", de: "Fahrgäste", ru: "пассажиров", ar: "مسافر", pl: "pasażerów", zh: "位乘客", it: "passeggeri" }[locale] || "passenger";
  return `${passengers} ${label}${locale === "en" && passengers !== 1 ? "s" : ""}`;
}

const TRANSFER_ZONE_NAMES: Record<string, string> = {
  hurghada_city: "Hurghada City", el_ahyaa: "El Ahyaa / North Hurghada", sahl_hasheesh: "Sahl Hasheesh",
  makadi_bay: "Makadi Bay", el_gouna: "El Gouna", soma_bay: "Soma Bay", safaga: "Safaga",
  el_quseir: "El Quseir", port_ghalib: "Port Ghalib", marsa_alam: "Marsa Alam",
};
const TRANSFER_VEHICLE_NAMES: Record<string, string> = {
  sedan: "Private Sedan", suv: "Private SUV", minivan: "Private Minivan", hiace: "Private Hiace / Van", minibus: "Private Minibus",
};

function buildTransferSummary(transfer: ParsedTransferRequest, quote: TransferQuote | undefined, guestSummary: string, price: string) {
  const zoneName = transfer.zone ? TRANSFER_ZONE_NAMES[transfer.zone] : "your accommodation";
  const airportName = transfer.airport === "RMF" ? "Marsa Alam Airport" : "Hurghada Airport";
  const journey = transfer.pickupPlaceText && transfer.dropoffPlaceText
    ? `${transfer.pickupPlaceText} → ${transfer.dropoffPlaceText}`
    : transfer.direction === "hotel_to_airport"
    ? `${zoneName} → ${airportName}`
    : transfer.direction === "hotel_to_hotel"
    ? `${transfer.pickupPlaceText || "Hotel"} → ${transfer.dropoffPlaceText || "Hotel"}`
    : `${airportName} → ${zoneName}`;
  const passengers = `${transfer.adults} adults` + (transfer.children ? ` · ${transfer.children} children` : "") + (transfer.infants ? ` · ${transfer.infants} infants` : "") + ` (Total: ${transfer.adults + transfer.children + transfer.infants})`;
  const luggage = [`${transfer.largeBags} large suitcases`, `${transfer.cabinBags} cabin bags`]
    .concat(transfer.oversizedItems.map((item) => `${item.quantity}× ${item.type.replace(/_/g, " ")}${item.note ? ` (${item.note})` : ""}`))
    .join(" · ");
  const seats = Object.entries(transfer.childSeats).map(([type, count]) => `${count} ${type} seat`).join(" · ") || "none";
  const vehicles = quote && !quote.requiresManualConfirmation
    ? quote.allocatedVehicles.map((entry) => `${entry.count}× ${TRANSFER_VEHICLE_NAMES[entry.vehicleClass] ?? entry.vehicleClass}`).join(" + ") + ` (${quote.vehicleCount} vehicle${quote.vehicleCount === 1 ? "" : "s"})`
    : "Quote requested — vehicle and fare to be confirmed by the team";
  const lines = [
    "PRIVATE TRANSFER",
    `Journey: ${journey}${transfer.tripType === "round_trip" ? " (round trip)" : " (one way)"}`,
    `Passengers: ${passengers}`,
    `Luggage: ${luggage}`,
    `Child seats: ${seats}`,
    transfer.wheelchair !== "none" ? `Wheelchair: ${transfer.wheelchair.replace(/_/g, " ")}` : "",
    `Vehicle: ${vehicles}`,
    `Price: ${quote && quote.requiresManualConfirmation ? "Quote requested" : `${price}`}`,
    transfer.flightNumber ? `Flight: ${transfer.flightNumber}` : "",
    transfer.tripType === "round_trip" ? `Return: ${transfer.returnDate} ${transfer.returnTime}${transfer.returnFlightNumber ? ` · flight ${transfer.returnFlightNumber}` : ""}` : "",
    transfer.hotelName ? `Hotel: ${transfer.hotelName}` : "",
    `Group summary: ${guestSummary}`,
  ];
  return lines.filter(Boolean).join("\n");
}

function localizedTransferName(service: string, locale: string) {
  const airport = { en: "Hurghada Airport one-way transfer", de: "Einfacher Transfer zum Flughafen Hurghada", ru: "Трансфер в одну сторону до аэропорта Хургады", ar: "خدمة نقل باتجاه واحد من أو إلى مطار الغردقة", pl: "Transfer w jedną stronę na lotnisko w Hurghadzie", zh: "赫尔格达机场单程接送", it: "Transfer di sola andata per l'aeroporto di Hurghada" };
  const senzo = { en: "Senzo Mall one-way transfer", de: "Einfacher Transfer zur Senzo Mall", ru: "Трансфер в одну сторону до Senzo Mall", ar: "خدمة نقل باتجاه واحد من أو إلى سنزو مول", pl: "Transfer w jedną stronę do Senzo Mall", zh: "Senzo Mall 单程接送", it: "Transfer di sola andata per il Senzo Mall" };
  return (service === "airport" ? airport : senzo)[locale as keyof typeof airport] || (service === "airport" ? airport.en : senzo.en);
}

function localizedMultiTripName(locale: string) {
  return { en: "Multi-trip booking", de: "Buchung mehrerer Ausflüge", ru: "Бронирование нескольких экскурсий", ar: "حجز رحلات متعددة", pl: "Rezerwacja wielu wycieczek", zh: "多行程预订", it: "Prenotazione di più escursioni" }[locale] || "Multi-trip booking";
}

async function deliverBookingNotification(
  database: SupabaseClient,
  bookingId: string,
  kind: "operator_whatsapp" | "operator_email" | "customer_email",
  deliver: () => Promise<{ success: boolean; reason?: string }>,
) {
  const { data: claimed, error: claimError } = await database.rpc("claim_booking_notification", {
    p_booking_id: bookingId,
    p_notification_kind: kind,
  });
  if (claimError) {
    console.error("Booking notification claim failed", { kind, message: claimError.message });
    return { success: false, reason: "claim-failed" };
  }
  if (!claimed) return { success: true, reason: "already-claimed-or-sent" };

  let result: { success: boolean; reason?: string };
  try {
    result = await deliver();
  } catch (error) {
    result = { success: false, reason: error instanceof Error ? error.message : "Delivery failed." };
  }
  const { error: finishError } = await database.rpc("finish_booking_notification", {
    p_booking_id: bookingId,
    p_notification_kind: kind,
    p_success: result.success,
    p_error: result.reason || null,
  });
  if (finishError) console.error("Booking notification completion failed", { kind, message: finishError.message });
  return result;
}

function extractBookingValue(message: string, label: string) {
  return message.split("\n").find((line) => line.startsWith(`${label}:`))?.slice(label.length + 1).trim();
}
