import { localePath, type Locale } from "@/lib/i18n";
import { giftText } from "@/lib/gift-i18n";
import { emailButton, emailDetails, emailIntro, emailParagraph, emailRow, emailSignoff, emailSite, emailTheme, renderEmail } from "@/lib/email/layout";
import type { GiftVoucher } from "@/lib/gift-vouchers";

export function giftMoney(amount: number | string, currency: string, locale: Locale = "en") {
  const value = Number(amount);
  try { return new Intl.NumberFormat(locale === "zh" ? "zh-CN" : locale, { style: "currency", currency }).format(value); }
  catch { return `${value.toFixed(2)} ${currency}`; }
}

/** The trip page with the code filled in at checkout. */
export function giftRedeemUrl(voucher: Pick<GiftVoucher, "locale" | "tour_slug" | "code">) {
  return `${emailSite}${localePath(voucher.locale, `/tours/${voucher.tour_slug}`)}${voucher.code ? `?gift=${voucher.code}` : ""}`;
}

const paymentLabel = (voucher: GiftVoucher) => giftText(voucher.locale)[voucher.payment_preference];

function details(voucher: GiftVoucher) {
  const t = giftText(voucher.locale);
  return [
    { label: t.reference, value: voucher.request_no, ltr: true },
    { label: t.trip, value: voucher.tour_title },
    { label: t.adults, value: String(voucher.adults) },
    { label: t.to, value: voucher.recipient_name },
    ...(voucher.code ? [{ label: t.code, value: voucher.code, ltr: true }] : []),
    ...(voucher.expires_on ? [{ label: t.validUntil, value: voucher.expires_on, ltr: true }] : []),
  ];
}

/** To the buyer right after the request: what happens next. */
export function buildGiftRequestEmail(voucher: GiftVoucher) {
  const t = giftText(voucher.locale);
  const theme = emailTheme(voucher.locale);
  return {
    subject: `${t.requestSubject}: ${voucher.request_no}`,
    html: renderEmail(theme, {
      title: t.requestSubject,
      preheader: t.requestBody,
      mastheadNote: { text: voucher.request_no, ltr: true },
      rows: [
        emailIntro(theme, { eyebrow: t.card, headline: t.requestHeadline, body: [emailParagraph(theme, t.requestBody, { last: true })] }),
        emailRow(emailDetails(theme, [...details(voucher), { label: t.payWith, value: paymentLabel(voucher) }], { label: t.value, value: giftMoney(voucher.amount, voucher.currency, voucher.locale) }), "0 42px 28px"),
        emailRow(emailParagraph(theme, t.terms, { small: true, last: true }), "0 42px 28px"),
      ],
      signoff: emailSignoff(voucher.locale, "warm"),
    }),
  };
}

/** To the buyer once payment is in: the gift card PDF is attached. */
export function buildGiftIssuedEmail(voucher: GiftVoucher) {
  const t = giftText(voucher.locale);
  const theme = emailTheme(voucher.locale);
  const body = t.issuedBody.replace("{name}", voucher.recipient_name);
  return {
    subject: `${t.issuedSubject}: ${voucher.code}`,
    html: renderEmail(theme, {
      title: t.issuedSubject,
      preheader: body,
      mastheadNote: { text: voucher.request_no, ltr: true },
      rows: [
        emailIntro(theme, { eyebrow: t.card, headline: t.issuedHeadline, body: [emailParagraph(theme, body, { last: true })] }),
        emailRow(emailDetails(theme, details(voucher), { label: t.value, value: giftMoney(voucher.amount, voucher.currency, voucher.locale) }), "0 42px 28px"),
        emailRow(emailParagraph(theme, t.howTo) + `<p style="margin:0 0 18px;">${emailButton(theme, voucher.tour_title, giftRedeemUrl(voucher))}</p>` + emailParagraph(theme, t.terms, { small: true, last: true }), "0 42px 28px"),
      ],
      signoff: emailSignoff(voucher.locale, "warm"),
    }),
  };
}

/** WhatsApp / office text for a new request; staff reply with payment details. */
export function buildGiftTeamNotice(voucher: GiftVoucher) {
  return [
    `🎁 New gift voucher request ${voucher.request_no}`,
    `Trip: ${voucher.tour_title}`,
    `Adults: ${voucher.adults} · Value: ${giftMoney(voucher.amount, voucher.currency)}`,
    `Buyer: ${voucher.buyer_name} · ${voucher.buyer_phone} · ${voucher.buyer_email}`,
    `For: ${voucher.recipient_name}`,
    `Wants to pay by: ${giftText("en")[voucher.payment_preference]}`,
    `Language: ${voucher.locale}`,
    "Send payment details, then mark it paid in Admin → Gift vouchers to issue the code.",
  ].join("\n");
}
