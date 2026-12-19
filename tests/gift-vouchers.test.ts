import { describe, expect, it } from "vitest";
import { tours } from "@/data/tours";
import { locales } from "@/lib/i18n";
import { giftCopy } from "@/lib/gift-i18n";
import { createGiftCardPdf } from "@/lib/gift-pdf";
import { buildGiftIssuedEmail, buildGiftRequestEmail, buildGiftTeamNotice, giftRedeemUrl } from "@/lib/gift-messages";
import { buildCustomerConfirmationEmail } from "@/lib/booking-communications-i18n";
import {
  giftAdultPrice, giftEligible, giftExpiry, giftValue, isGiftCode, newGiftCode, newGiftRequestNo, quoteGift, validateGiftRequest, type GiftVoucher,
} from "@/lib/gift-vouchers";

const voucher: GiftVoucher = {
  id: "00000000-0000-4000-8000-000000000000", request_no: "GV-20261219-AB12", code: "GIFT-7KQM-R4TZ", status: "active",
  tour_slug: "full-day-snorkeling", tour_title: "Full Day Snorkeling", adults: 2, amount: 70, currency: "EUR", locale: "en",
  buyer_name: "Anna Müller", buyer_email: "anna@example.com", buyer_phone: "+491511234567", recipient_name: "Lukas", message: "Happy birthday!",
  payment_preference: "paypal", paid_method: "paypal", paid_on: "2026-12-19", paid_reference: "PP-1", expires_on: "2027-12-19",
  issued_at: "2026-12-19T10:00:00Z", issued_by_email: null, booking_id: null, guest_payment_id: null, redeemed_amount: null, redeemed_at: null,
  void_reason: null, voided_at: null, created_at: "2026-12-19T09:00:00Z",
};

describe("gift voucher codes", () => {
  it("generates unambiguous codes the database accepts", () => {
    const codes = new Set(Array.from({ length: 200 }, newGiftCode));
    expect(codes.size).toBe(200);
    for (const code of codes) {
      expect(code).toMatch(/^GIFT-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
      expect(code.slice(5)).not.toMatch(/[01IO]/);
      expect(isGiftCode(code)).toBe(true);
    }
    expect(newGiftRequestNo(new Date("2026-12-19T12:00:00Z"))).toMatch(/^GV-20261219-[A-Z0-9]{4}$/);
    expect(isGiftCode("WELCOME10")).toBe(false);
  });

  it("is valid for 12 months from the payment date", () => {
    expect(giftExpiry("2026-12-19")).toBe("2027-12-19");
    expect(giftExpiry("2028-02-29")).toBe("2029-03-01");
  });
});

describe("gift eligibility and value", () => {
  it("offers gifts on simple per-person trips only", () => {
    const eligible = tours.filter(giftEligible);
    expect(eligible.length).toBeGreaterThan(5);
    for (const tour of eligible) {
      expect(tour.bookingMode).not.toBe("inquiry");
      expect(tour.boatOptions?.length ?? 0).toBe(0);
      expect(tour.groupPricing?.length ?? 0).toBe(0);
      expect(tour.pricingMode).not.toBe("per-booking");
    }
    expect(tours.filter((tour) => tour.boatOptions?.length).some(giftEligible)).toBe(false);
  });

  it("values the gift at the adult price times adults", () => {
    const tour = tours.filter(giftEligible)[0];
    expect(giftValue(tour, 3)).toBeCloseTo(giftAdultPrice(tour) * 3, 2);
  });
});

describe("gift request validation", () => {
  const valid = { tourSlug: "full-day-snorkeling", adults: 2, locale: "de", buyerName: "Anna", buyerEmail: "Anna@Example.com", buyerPhone: "+49 1511 2345678", recipientName: "Lukas", message: " Hi ", paymentPreference: "paypal" };
  it("normalizes a valid request", () => {
    const result = validateGiftRequest(valid);
    expect(result.data).toMatchObject({ adults: 2, locale: "de", buyerEmail: "anna@example.com", buyerPhone: "+4915112345678", message: "Hi" });
  });
  it.each([
    [{ adults: 0 }, /adults/],
    [{ adults: 31 }, /adults/],
    [{ buyerEmail: "nope" }, /email/],
    [{ recipientName: " " }, /receiving/],
    [{ paymentPreference: "cash" }, /pay/],
    [{ tourSlug: "../etc" }, /trip/],
  ])("rejects %o", (change, message) => {
    expect(validateGiftRequest({ ...valid, ...change }).error).toMatch(message);
  });
});

describe("gift checkout quote", () => {
  it("covers up to the voucher value and shows what is left to pay", () => {
    expect(quoteGift(voucher, 100, "EUR", "full-day-snorkeling", "2027-01-01")).toMatchObject({ discount: 70, total: 30, kind: "gift" });
    expect(quoteGift(voucher, 50, "eur", "full-day-snorkeling", "2027-01-01")).toMatchObject({ discount: 50, total: 0 });
  });
  it("refuses another trip, currency, expired or used voucher", () => {
    expect(() => quoteGift(voucher, 100, "EUR", "orange-bay", "2027-01-01")).toThrow(/different trip/);
    expect(() => quoteGift(voucher, 100, "USD", "full-day-snorkeling", "2027-01-01")).toThrow(/currency/);
    expect(() => quoteGift(voucher, 100, "EUR", "full-day-snorkeling", "2028-01-01")).toThrow(/expired/);
    expect(() => quoteGift({ ...voucher, status: "redeemed" }, 100, "EUR", "full-day-snorkeling", "2027-01-01")).toThrow(/used/);
  });
});

describe("gift copy, card and emails", () => {
  it("has every text in every language", () => {
    const keys = Object.keys(giftCopy.en).sort();
    for (const locale of locales) {
      expect(Object.keys(giftCopy[locale]).sort()).toEqual(keys);
      for (const value of Object.values(giftCopy[locale])) expect(value.trim().length).toBeGreaterThan(0);
      expect(giftCopy[locale].doneBody).toContain("{ref}");
      expect(giftCopy[locale].issuedBody).toContain("{name}");
    }
  });

  it.each(locales)("renders the gift card PDF in %s", async (locale) => {
    const pdf = await createGiftCardPdf({ ...voucher, locale });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(5000);
  });

  it("refuses a gift card before the voucher is issued", async () => {
    await expect(createGiftCardPdf({ ...voucher, code: null, status: "requested" })).rejects.toThrow();
  });

  it("links the card to the trip with the code filled in", () => {
    expect(giftRedeemUrl({ ...voucher, locale: "de" })).toBe("https://dailyredsea.com/de/tours/full-day-snorkeling?gift=GIFT-7KQM-R4TZ");
    expect(giftRedeemUrl(voucher)).toBe("https://dailyredsea.com/tours/full-day-snorkeling?gift=GIFT-7KQM-R4TZ");
  });

  it("builds buyer emails and the team notice", () => {
    const issued = buildGiftIssuedEmail(voucher);
    expect(issued.subject).toContain("GIFT-7KQM-R4TZ");
    expect(issued.html).toContain("Lukas");
    expect(issued.html).toContain("?gift=GIFT-7KQM-R4TZ");
    const request = buildGiftRequestEmail({ ...voucher, code: null, expires_on: null, status: "requested" });
    expect(request.html).toContain("GV-20261219-AB12");
    expect(request.html).not.toContain("GIFT-7KQM");
    expect(buildGiftTeamNotice(voucher)).toMatch(/PayPal[\s\S]*Admin → Gift vouchers/);
  });

  it("escapes buyer-supplied text in emails", () => {
    const html = buildGiftIssuedEmail({ ...voucher, recipient_name: "<img src=x onerror=alert(1)>" }).html;
    expect(html).not.toContain("<img src=x");
  });

  it("shows the gift prepayment and the cash left in the booking confirmation", () => {
    const email = buildCustomerConfirmationEmail({ locale: "en", customerName: "Lukas", reference: "DRS-1", amount: 100, currency: "EUR", gift: { code: "GIFT-7KQM-R4TZ", amount: 70 } });
    expect(email.html).toContain("Gift voucher GIFT-7KQM-R4TZ");
    expect(email.html).toContain("€30.00");
  });
});
