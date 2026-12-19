"use client";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Gift, X } from "lucide-react";
import type { CountryCode } from "@/lib/phone";
import { useSiteSettings } from "@/components/settings/SiteSettingsContext";
import PhoneNumberInput from "@/components/booking/PhoneNumberInput";
import { giftText } from "@/lib/gift-i18n";
import { isLocale } from "@/lib/i18n";
import { trackEvent } from "@/lib/analytics";
import { giftPaymentPreferences, type GiftPaymentPreference } from "@/lib/gift-vouchers";

type Props = { tourSlug: string; tourName: string; adultPrice: number; currency: "USD" | "EUR" | "SAR"; defaultCountry?: CountryCode };

/** "Give as a gift": a request the team confirms on WhatsApp; the gift card is emailed once payment is in. */
export default function GiftRequestForm({ tourSlug, tourName, adultPrice, currency, defaultCountry = "EG" }: Props) {
  const { formatPrice, language } = useSiteSettings();
  const locale = isLocale(language) ? language : "en";
  const t = giftText(locale);
  const dialog = useRef<HTMLDialogElement>(null);
  const [adults, setAdults] = useState(2);
  const [phone, setPhone] = useState("");
  const [payment, setPayment] = useState<GiftPaymentPreference>("instapay");
  const [status, setStatus] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");
  const [reference, setReference] = useState("");
  const value = Math.round(adultPrice * adults * 100) / 100;

  useEffect(() => {
    const node = dialog.current;
    const reset = () => { if (status === "done") { setStatus("idle"); setReference(""); } };
    node?.addEventListener("close", reset);
    return () => node?.removeEventListener("close", reset);
  }, [status]);

  function open() {
    setError("");
    dialog.current?.showModal();
    trackEvent("gift_request_open", { item_name: tourName, currency, value });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setStatus("sending");
    setError("");
    try {
      const response = await fetch("/api/gifts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tourSlug, adults, locale, buyerPhone: phone, paymentPreference: payment,
          buyerName: form.get("buyerName"), buyerEmail: form.get("buyerEmail"),
          recipientName: form.get("recipientName"), message: form.get("message"),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.success) throw new Error(typeof data.error === "string" ? data.error : t.error);
      setReference(data.requestNo);
      setStatus("done");
      trackEvent("gift_request_submit", { item_name: tourName, currency, value });
    } catch (caught) {
      setStatus("idle");
      setError(locale === "en" && caught instanceof Error ? caught.message : t.error);
    }
  }

  const field = "mt-1.5 w-full rounded-xl border border-line bg-white px-3.5 py-3 text-base text-ink outline-none focus:border-ocean-dark focus:ring-2 focus:ring-ocean-tint";
  return (
    <>
      <button type="button" onClick={open} className="mt-3 flex w-full items-center justify-center gap-2 rounded-full border border-line bg-white px-4 py-3 text-sm font-bold text-ink transition hover:border-ocean-dark hover:bg-ocean-tint/40">
        <Gift size={17} className="text-cta" aria-hidden="true" />{t.giveGift}
      </button>
      <dialog ref={dialog} aria-labelledby="gift-title" className="m-auto w-[min(100vw-1.5rem,34rem)] max-h-[92dvh] overflow-y-auto rounded-3xl bg-white p-0 text-ink shadow-2xl backdrop:bg-ink/50">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-line bg-white px-5 py-4 sm:px-6">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-cta">{t.giveGift}</p><h2 id="gift-title" className="mt-1 text-lg font-black leading-tight">{tourName}</h2></div>
          <button type="button" onClick={() => dialog.current?.close()} className="rounded-full p-2 text-muted hover:bg-surface-muted" aria-label="Close"><X size={20} /></button>
        </div>
        {status === "done" ? (
          <div className="px-5 py-8 text-center sm:px-6" role="status">
            <Gift size={36} className="mx-auto text-cta" aria-hidden="true" />
            <p className="mt-3 text-xl font-black">{t.doneTitle}</p>
            <p className="mt-2 text-sm text-muted">{t.doneBody.replace("{ref}", reference)}</p>
            <button type="button" onClick={() => dialog.current?.close()} className="mt-6 rounded-full bg-ink px-6 py-3 text-sm font-bold text-white">{t.back}</button>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4 px-5 py-5 sm:px-6">
            <p className="text-sm text-muted">{t.intro}</p>
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-ocean-tint/50 p-4">
              <label className="text-sm font-bold">{t.adults}
                <select value={adults} onChange={(event) => setAdults(Number(event.target.value))} className="ms-3 rounded-lg border border-line bg-white px-3 py-2 text-base">
                  {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
                </select>
              </label>
              <p className="text-end"><span className="block text-xs text-muted">{t.value}</span><strong className="text-xl font-black">{formatPrice(String(value), currency)}</strong></p>
            </div>
            <label className="block text-sm font-bold">{t.recipient}<input name="recipientName" required maxLength={120} className={field} /></label>
            <label className="block text-sm font-bold">{t.message}<textarea name="message" maxLength={500} rows={2} className={field} /></label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-bold">{t.yourName}<input name="buyerName" required minLength={2} maxLength={120} autoComplete="name" className={field} /></label>
              <label className="block text-sm font-bold">{t.yourEmail}<input name="buyerEmail" type="email" required maxLength={254} autoComplete="email" className={field} /></label>
            </div>
            <label className="block text-sm font-bold">{t.yourWhatsApp}<PhoneNumberInput defaultCountry={defaultCountry} value={phone} onChange={setPhone} language={locale} required /></label>
            <fieldset><legend className="text-sm font-bold">{t.payWith}</legend>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {giftPaymentPreferences.map((option) => (
                  <label key={option} className={`cursor-pointer rounded-xl border-2 px-2 py-2.5 text-center text-sm font-semibold ${payment === option ? "border-ocean-dark bg-ocean-tint/50" : "border-line"}`}>
                    <input type="radio" name="payment" value={option} checked={payment === option} onChange={() => setPayment(option)} className="sr-only" />{t[option]}
                  </label>
                ))}
              </div>
              <p className="mt-2 text-xs text-muted">{t.payNote}</p>
            </fieldset>
            <p className="text-xs text-muted">{t.terms}</p>
            {error ? <p className="text-sm font-bold text-rose-700" role="alert">{error}</p> : null}
            <button type="submit" disabled={status === "sending"} className="w-full rounded-full bg-cta hover:bg-cta-dark px-5 py-3.5 text-base font-black text-white disabled:opacity-60">{status === "sending" ? t.sending : `${t.submit} · ${formatPrice(String(value), currency)}`}</button>
          </form>
        )}
      </dialog>
    </>
  );
}
