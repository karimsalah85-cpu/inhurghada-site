import { createPdfDocument, renderPdfToBuffer } from "@/lib/pdf/render";
import { pdfColors, pdfPage } from "@/lib/pdf/theme";
import { drawPdfLogo } from "@/lib/pdf/logo";
import { pdfTextHeight, pdfWrite } from "@/lib/pdf/components";
import { renderQrCodePng } from "@/lib/pdf/qrcode";
import { registerAllScriptFonts } from "@/lib/pdf/script-font";
import { giftText } from "@/lib/gift-i18n";
import { giftRedeemUrl, giftMoney } from "@/lib/gift-messages";
import type { GiftVoucher } from "@/lib/gift-vouchers";

/** One-page printable gift card: who it is for, the trip, the code and how to use it. */
export async function createGiftCardPdf(voucher: GiftVoucher): Promise<Buffer> {
  if (!voucher.code || !voucher.expires_on) throw new Error("Only issued vouchers have a gift card.");
  const locale = voucher.locale;
  const t = giftText(locale);
  const rtl = locale === "ar";
  const url = giftRedeemUrl(voucher);
  const doc = createPdfDocument({ title: `Daily Red Sea - ${t.card} - ${voucher.code}`, locale });
  registerAllScriptFonts(doc);
  doc.addPage();
  const margin = pdfPage.margin;
  const width = pdfPage.width - margin * 2;

  doc.rect(0, 0, pdfPage.width, pdfPage.height).fill(pdfColors.sand);
  drawPdfLogo(doc, { x: rtl ? pdfPage.width - margin : margin, y: 34, width: 165, variant: "dark", align: rtl ? "right" : "left" });
  doc.moveTo(margin, 74).lineTo(pdfPage.width - margin, 74).strokeColor(pdfColors.aqua).lineWidth(0.8).stroke();

  // Latin names inside a right-to-left line come out reversed, so names,
  // codes and links always get a line of their own in their own direction.
  const dir = (value: string) => rtl && /[\u0600-\u06FF]/.test(value);
  const align = rtl ? "right" as const : "left" as const;

  // The card itself.
  const cardY = 100;
  const cardHeight = 350;
  doc.save();
  doc.roundedRect(margin, cardY, width, cardHeight, 18).clip();
  doc.rect(margin, cardY, width, cardHeight).fill(pdfColors.navy);
  doc.circle(rtl ? margin + 40 : margin + width - 40, cardY + 40, 120).fillOpacity(0.08).fill(pdfColors.aqua).fillOpacity(1);
  doc.restore();
  const inner = margin + 30;
  const innerWidth = width - 60;
  pdfWrite(doc, rtl ? t.card : t.card.toUpperCase(), inner, cardY + 28, innerWidth, { size: 10, color: pdfColors.aqua, rtl, letterSpacing: rtl ? 0 : 2 });
  pdfWrite(doc, t.to, inner, cardY + 52, innerWidth, { size: 11, color: "#BFD7E3", rtl });
  pdfWrite(doc, voucher.recipient_name, inner, cardY + 68, innerWidth, { size: 26, color: pdfColors.white, rtl: dir(voucher.recipient_name), align, bold: true });
  const titleHeight = pdfTextHeight(doc, voucher.tour_title, innerWidth, 15, dir(voucher.tour_title));
  pdfWrite(doc, voucher.tour_title, inner, cardY + 112, innerWidth, { size: 15, color: pdfColors.white, rtl: dir(voucher.tour_title), align, wrap: true });
  const detailsY = cardY + 120 + titleHeight;
  pdfWrite(doc, `${voucher.adults} × ${t.adults}   ·   ${giftMoney(voucher.amount, voucher.currency, locale)}`, inner, detailsY, innerWidth, { size: 11, color: "#BFD7E3", rtl });
  pdfWrite(doc, t.from, inner, detailsY + 22, innerWidth, { size: 9, color: "#BFD7E3", rtl });
  pdfWrite(doc, voucher.buyer_name, inner, detailsY + 35, innerWidth, { size: 12, color: pdfColors.white, rtl: dir(voucher.buyer_name), align });

  // Code strip.
  const stripY = cardY + cardHeight - 104;
  doc.roundedRect(inner, stripY, innerWidth, 76, 12).fill(pdfColors.white);
  const qrSize = 60;
  const qr = await renderQrCodePng(url, 240);
  const qrX = rtl ? inner + 8 : inner + innerWidth - qrSize - 8;
  doc.image(qr, qrX, stripY + 8, { width: qrSize, height: qrSize });
  const textX = rtl ? inner + qrSize + 20 : inner + 16;
  const textWidth = innerWidth - qrSize - 36;
  pdfWrite(doc, t.code, textX, stripY + 12, textWidth, { size: 9, color: pdfColors.muted, rtl });
  pdfWrite(doc, voucher.code, textX, stripY + 26, textWidth, { size: 22, color: pdfColors.coral, bold: true, letterSpacing: 1.5, align });
  pdfWrite(doc, `${t.validUntil} ${voucher.expires_on}`, textX, stripY + 54, textWidth, { size: 9, color: pdfColors.text, rtl });

  // Message, then how to use it.
  let y = cardY + cardHeight + 28;
  if (voucher.message) {
    const quoted = rtl ? voucher.message : `“${voucher.message}”`;
    pdfWrite(doc, quoted, margin, y, width, { size: 13, color: pdfColors.navy, rtl: dir(quoted), align, wrap: true, lineGap: 4 });
    y += pdfTextHeight(doc, quoted, width, 13, dir(quoted), 4) + 6;
    pdfWrite(doc, `— ${voucher.buyer_name}`, margin, y, width, { size: 10, color: pdfColors.muted, rtl: dir(voucher.buyer_name), align });
    y += 30;
  }
  pdfWrite(doc, t.howTo, margin, y, width, { size: 10.5, color: pdfColors.text, rtl, wrap: true, lineGap: 3 });
  y += pdfTextHeight(doc, t.howTo, width, 10.5, rtl, 3) + 6;
  pdfWrite(doc, url.replace(/^https:\/\//, ""), margin, y, width, { size: 10.5, color: pdfColors.aqua, align });
  y += 26;
  pdfWrite(doc, t.terms, margin, y, width, { size: 9, color: pdfColors.muted, rtl, wrap: true, lineGap: 2 });

  pdfWrite(doc, `Daily Red Sea   ·   dailyredsea.com   ·   ${voucher.request_no}`, margin, pdfPage.height - 40, width, { size: 7.5, color: pdfColors.muted, align: "left" });
  doc.end();
  return renderPdfToBuffer(doc);
}
