"use client";
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { giftPaidMethods, type GiftStatus, type GiftVoucher } from "@/lib/gift-vouchers";
import { giftMoney } from "@/lib/gift-messages";

type Row = GiftVoucher & { booking: { reference: string; status: string; date: string } | null };
const statusStyles: Record<GiftStatus, string> = {
  requested: "bg-amber-100 text-amber-900", active: "bg-emerald-100 text-emerald-900", redeemed: "bg-sky-100 text-sky-900", void: "bg-slate-200 text-slate-700",
};
const methodLabels: Record<string, string> = { instapay: "InstaPay", paypal: "PayPal", bank_transfer: "Bank transfer", vodafone_cash: "Vodafone Cash", card: "Card", other: "Other" };
const today = () => new Date().toISOString().slice(0, 10);

export default function AdminGiftVouchers() {
  const [rows, setRows] = useState<Row[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<GiftStatus | "all">("all");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [issuing, setIssuing] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/gift-vouchers", { cache: "no-store" }).catch(() => null);
    setLoaded(true);
    if (!response) return setError("Could not load gift vouchers. Check your connection and reload.");
    const data = await response.json().catch(() => ({}));
    if (!response.ok) return setError(data.error || "Could not load gift vouchers.");
    setRows(data.vouchers || []);
  }, []);
  useEffect(() => {
    const timeout = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  async function act(id: string, payload: Record<string, unknown>, success: (voucher: Row, data: { emailSent?: boolean }) => string) {
    setBusy(id); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/gift-vouchers", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...payload }) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not update the gift voucher.");
      setNotice(success(data.voucher, data)); setIssuing(null); await load();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not update the gift voucher."); }
    finally { setBusy(""); }
  }

  function issue(event: FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void act(id, { action: "issue", paidMethod: form.get("paidMethod"), paidOn: form.get("paidOn"), paidReference: form.get("paidReference") },
      (voucher, data) => `Issued ${voucher.code}. ${data.emailSent ? "Gift card emailed to the buyer." : "The email did not send: download the card and send it on WhatsApp."}`);
  }
  function voidVoucher(row: Row) {
    const reason = window.prompt(`Void ${row.code ?? row.request_no}? Enter the reason (for example "Refunded on request").`);
    if (reason) void act(row.id, { action: "void", reason }, () => `${row.code ?? row.request_no} voided.`);
  }
  function reopen(row: Row) {
    if (window.confirm(`Reopen ${row.code}? Its deposit on cancelled booking ${row.booking?.reference} is reversed and the code can be used again.`)) {
      void act(row.id, { action: "reopen" }, () => `${row.code} can be used again.`);
    }
  }

  const visible = useMemo(() => rows.filter((row) => filter === "all" || row.status === filter), [rows, filter]);
  const unused = useMemo(() => {
    const totals = new Map<string, number>();
    for (const row of rows) if (row.status === "active") totals.set(row.currency, (totals.get(row.currency) || 0) + Number(row.amount));
    return [...totals].map(([currency, amount]) => giftMoney(amount, currency)).join(" + ") || "None";
  }, [rows]);
  const field = "mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-normal";

  return <section className="space-y-5">
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-2xl bg-white p-4 shadow-sm"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Waiting for payment</p><p className="mt-1 text-2xl font-black">{loaded ? rows.filter((row) => row.status === "requested").length : "…"}</p></div>
      <div className="rounded-2xl bg-white p-4 shadow-sm"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Unused gift vouchers</p><p className="mt-1 text-2xl font-black">{loaded ? unused : "…"}</p><p className="text-xs text-slate-500">Paid, not yet used: trips still owed.</p></div>
      <div className="rounded-2xl bg-white p-4 shadow-sm"><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Used</p><p className="mt-1 text-2xl font-black">{loaded ? rows.filter((row) => row.status === "redeemed").length : "…"}</p></div>
    </div>
    {error ? <p role="alert" className="rounded-xl bg-rose-50 p-4 text-rose-800">{error}</p> : null}
    {notice ? <p role="status" className="rounded-xl bg-emerald-50 p-4 text-emerald-800">{notice}</p> : null}
    <div className="flex flex-wrap gap-2">{(["all", "requested", "active", "redeemed", "void"] as const).map((value) => <button key={value} type="button" onClick={() => setFilter(value)} className={`rounded-full px-4 py-1.5 text-sm font-bold capitalize ${filter === value ? "bg-slate-900 text-white" : "bg-white text-slate-700 shadow-sm"}`}>{value}</button>)}</div>
    <div className="grid gap-3">
      {visible.map((row) => <article key={row.id} className="rounded-2xl bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-2"><span className={`rounded-full px-2.5 py-0.5 text-xs font-bold capitalize ${statusStyles[row.status]}`}>{row.status}</span><span className="font-mono text-sm font-bold">{row.code ?? row.request_no}</span>{row.code ? <span className="text-xs text-slate-500">{row.request_no}</span> : null}</p>
            <h3 className="mt-2 font-black">{row.tour_title} · {row.adults} adult{row.adults === 1 ? "" : "s"} · {giftMoney(row.amount, row.currency)}</h3>
            <p className="mt-1 text-sm text-slate-600">From {row.buyer_name} · <a className="underline" href={`https://wa.me/${row.buyer_phone.replace(/\D/g, "")}`} target="_blank" rel="noreferrer">{row.buyer_phone}</a> · {row.buyer_email}</p>
            <p className="text-sm text-slate-600">For {row.recipient_name} · wants to pay by {methodLabels[row.payment_preference]} · {row.locale.toUpperCase()} · {row.created_at.slice(0, 10)}</p>
            {row.paid_method ? <p className="text-sm text-slate-600">Paid {row.paid_on} by {methodLabels[row.paid_method] ?? row.paid_method}{row.paid_reference ? ` (${row.paid_reference})` : ""} · valid until {row.expires_on}</p> : null}
            {row.booking ? <p className="text-sm text-slate-600">Used on booking {row.booking.reference} ({row.booking.status}, trip {row.booking.date}) for {giftMoney(row.redeemed_amount ?? 0, row.currency)}</p> : null}
            {row.void_reason ? <p className="text-sm text-slate-600">Voided: {row.void_reason}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {row.status === "requested" ? <button type="button" onClick={() => setIssuing(issuing === row.id ? null : row.id)} className="rounded-xl bg-cyan-700 px-4 py-2 text-sm font-bold text-white">Mark paid &amp; issue</button> : null}
            {row.status === "active" ? <><a href={`/api/admin/gift-vouchers/${row.id}/card`} target="_blank" rel="noreferrer" className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">Gift card PDF</a><button type="button" disabled={busy === row.id} onClick={() => act(row.id, { action: "resend" }, (_v, data) => data.emailSent ? "Gift card emailed again." : "The email did not send.")} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">Email again</button></> : null}
            {row.status === "requested" || row.status === "active" ? <button type="button" disabled={busy === row.id} onClick={() => voidVoucher(row)} className="rounded-xl border border-rose-200 px-4 py-2 text-sm font-bold text-rose-700">Void</button> : null}
            {row.status === "redeemed" && row.booking?.status === "cancelled" ? <button type="button" disabled={busy === row.id} onClick={() => reopen(row)} className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold">Reopen gift</button> : null}
          </div>
        </div>
        {issuing === row.id ? <form onSubmit={(event) => issue(event, row.id)} className="mt-4 grid gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-3">
          <label className="text-sm font-bold">Paid by<select name="paidMethod" defaultValue={row.payment_preference} className={field}>{giftPaidMethods.map((method) => <option key={method} value={method}>{methodLabels[method]}</option>)}</select></label>
          <label className="text-sm font-bold">Payment date<input name="paidOn" type="date" required max={today()} defaultValue={today()} className={field} /></label>
          <label className="text-sm font-bold">Reference<input name="paidReference" maxLength={120} placeholder="Transaction ID" className={field} /></label>
          <p className="text-xs text-slate-500 sm:col-span-3">Check that {giftMoney(row.amount, row.currency)} has arrived. Issuing creates the code, sets validity to 12 months from the payment date and emails the gift card to {row.buyer_email}.</p>
          <button disabled={busy === row.id} className="rounded-xl bg-cyan-700 px-5 py-2.5 font-bold text-white disabled:opacity-50 sm:col-span-3">{busy === row.id ? "Issuing…" : "Issue gift voucher"}</button>
        </form> : null}
      </article>)}
      {!loaded ? <p role="status" className="rounded-2xl bg-white p-6 text-sm text-slate-500 shadow-sm">Loading gift vouchers…</p>
        : !visible.length ? <p className="rounded-2xl bg-white p-6 text-sm text-slate-500 shadow-sm">No gift vouchers here yet.</p> : null}
    </div>
  </section>;
}
