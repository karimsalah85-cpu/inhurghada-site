import { readSupplierBookingView, type SupplierBookingView } from "@/lib/supplier-booking-view";
import { emailIntro, emailDetails, emailParagraph, emailSignoff, emailTheme, renderEmail, emailRow, emailButton } from "@/lib/email/layout";

export type SupplierBookingDetails = SupplierBookingView;
export function formatMoney(amount: number, currency: string) {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function formatTripDate(value: string | null) {
  if (!value) return "Date to be confirmed";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(date);
}

export type DetailRow = [label:string,value:string];
export function detailRows(value: SupplierBookingView, locale:"en"|"ar"="en"): DetailRow[] {
  const d=readSupplierBookingView(value);
  const rows:DetailRow[]=[["Booking",d.reference],["Guest",d.guestName],["Trip",d.trip],["Date",formatTripDate(d.date)],["Adults",String(d.adults)],["Children",String(d.children)],["Pickup",d.pickup || "To be confirmed"],["Zone",d.zone || "To be confirmed"],["Pickup time",d.pickupTime || "To be confirmed"],["Status",d.status]];
  if(d.specialNeeds.nonSwimmers) rows.push(["Non-swimmers",String(d.specialNeeds.nonSwimmers)]);
  if(d.specialNeeds.certification) rows.push(["Certification",d.specialNeeds.certification.replace(/_/g," ")]);
  if(d.specialNeeds.medicalAssistance) rows.push(["Medical assistance","Contact Daily Red Sea operations"]);
  if(d.specialNeeds.dietaryAssistance) rows.push(["Dietary assistance","Contact Daily Red Sea operations"]);
  if(d.ops_note_for_supplier) rows.push(["Note from operations",d.ops_note_for_supplier]);
  if(locale==="ar") {
    const labels:Record<string,string>={Booking:"رقم الحجز",Guest:"الضيف",Trip:"الرحلة",Date:"التاريخ",Adults:"البالغون",Children:"الأطفال",Pickup:"فندق الاستلام",Zone:"المنطقة","Pickup time":"وقت الاستلام",Status:"الحالة","Non-swimmers":"غير السباحين",Certification:"شهادة الغوص","Medical assistance":"مساعدة طبية","Dietary assistance":"متطلبات الطعام","Note from operations":"ملاحظة العمليات"};
    const values:Record<string,string>={"To be confirmed":"سيتم التأكيد","Contact Daily Red Sea operations":"يرجى التواصل مع فريق العمليات",sent:"بانتظار الرد",confirmed:"مؤكد",new:"جديد",declined:"تم الاعتذار",cancelled:"ملغى",change_requested:"طلب تعديل"};
    return rows.map(([label,value])=>[labels[label]||label,values[value]||value]);
  }
  return rows;
}
export type MessageKind="request"|"reminder"|"update"|"cancelled"|"payment_sent";
export type SupplierMessageInput={kind:MessageKind;supplierName:string;details:SupplierBookingView;link:string};
const headline:Record<MessageKind,string>={request:"New booking request",reminder:"Booking reminder",update:"Booking updated",cancelled:"Booking cancelled",payment_sent:"Please contact operations"};
export function buildSupplierMessage(input:SupplierMessageInput) {
  const rows=detailRows(input.details);
  return [`Daily Red Sea — ${headline[input.kind]}`,"",...rows.map(([k,v])=>`${k}: ${v}`),"",...(input.kind==="cancelled"?["This booking has been cancelled."]:["Confirm or decline:",input.link,"للتأكيد أو الاعتذار اضغط على الرابط"])].join("\n");
}
export function buildSupplierEmail(input: SupplierMessageInput) {
  const theme = emailTheme("en");
  const rows = detailRows(input.details);
  const action = input.kind === "cancelled"
    ? emailParagraph(theme, "Booking cancelled · تم إلغاء الحجز")
    : emailButton(theme, "Confirm or decline · تأكيد أو اعتذار", input.link);
  return {
    subject: `${headline[input.kind]} · ${input.details.reference}`,
    text: buildSupplierMessage(input),
    html: renderEmail(theme, {
      title: headline[input.kind], preheader: input.details.reference,
      rows: [emailIntro(theme,{eyebrow:"Supplier request",headline:headline[input.kind],body:[]}),emailRow(emailDetails(theme, rows.map(([label, value]) => ({ label, value }))), "16px 24px"), emailRow(action, "16px 24px")],
      signoff: emailSignoff("en"),
    }),
  };
}

// ---------------------------------------------------------------------------
// State machine
// ---------------------------------------------------------------------------

export type RequestStatus = "sent" | "confirmed" | "declined" | "change_requested" | "cancelled";
export type PaymentStatus = "none" | "sent" | "received" | "disputed";
export type SupplierAction = "confirm" | "decline" | "change" | "payment_received" | "payment_disputed";

export const supplierActions: SupplierAction[] = ["confirm", "decline", "change", "payment_received", "payment_disputed"];

export type Transition =
  | { ok: true; noop: boolean; status?: RequestStatus; paymentStatus?: PaymentStatus; event: "confirmed" | "declined" | "change_requested" | "payment_received" | "payment_disputed" }
  | { ok: false; reason: "cancelled" | "not_allowed" | "note_required" | "no_payment" };

/** What a supplier response does from the request's current state. Repeating the same answer is a harmless no-op. */
export function supplierTransition(current: { status: RequestStatus; payment_status: PaymentStatus }, action: SupplierAction, note?: string | null): Transition {
  const hasNote = Boolean(note && note.trim().length >= 3);
  if (action === "payment_received" || action === "payment_disputed") {
    if (current.payment_status === "none") return { ok: false, reason: "no_payment" };
    if (action === "payment_received") {
      if (current.payment_status === "received") return { ok: true, noop: true, event: "payment_received" };
      return { ok: true, noop: false, paymentStatus: "received", event: "payment_received" };
    }
    if (!hasNote) return { ok: false, reason: "note_required" };
    if (current.payment_status === "disputed") return { ok: true, noop: true, event: "payment_disputed" };
    if (current.payment_status !== "sent") return { ok: false, reason: "not_allowed" };
    return { ok: true, noop: false, paymentStatus: "disputed", event: "payment_disputed" };
  }
  if (current.status === "cancelled") return { ok: false, reason: "cancelled" };
  switch (action) {
    case "confirm":
      if (current.status === "confirmed") return { ok: true, noop: true, event: "confirmed" };
      if (current.status === "sent" || current.status === "change_requested") return { ok: true, noop: false, status: "confirmed", event: "confirmed" };
      return { ok: false, reason: "not_allowed" };
    case "decline":
      if (current.status === "declined") return { ok: true, noop: true, event: "declined" };
      return { ok: true, noop: false, status: "declined", event: "declined" };
    case "change":
      if (!hasNote) return { ok: false, reason: "note_required" };
      if (current.status === "declined") return { ok: false, reason: "not_allowed" };
      return { ok: true, noop: false, status: "change_requested", event: "change_requested" };
  }
}

export const statusLabels: Record<RequestStatus, string> = {
  sent: "Waiting for reply",
  confirmed: "Confirmed",
  declined: "Declined",
  change_requested: "Change requested",
  cancelled: "Cancelled",
};

export const paymentLabels: Record<PaymentStatus, string> = {
  none: "Not paid yet",
  sent: "Payment sent · awaiting receipt",
  received: "Payment received",
  disputed: "Payment not received",
};

export const paymentMethods = ["cash", "bank_transfer", "instapay", "vodafone_cash", "other"] as const;

/** WhatsApp numbers are stored free-form; Twilio and wa.me need digits in international form. */
export function whatsappDigits(value: string | null | undefined) {
  if (!value) return null;
  let digits = value.replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  digits = digits.replace(/\+/g, "");
  // Egyptian local mobile format (01xxxxxxxxx) → +20 1xxxxxxxxx
  if (/^01[0125]\d{8}$/.test(digits)) digits = `2${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : null;
}
