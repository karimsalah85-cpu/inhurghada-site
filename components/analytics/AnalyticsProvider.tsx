"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { usePublicPathname } from "@/lib/use-public-pathname";
import { captureLandingAttribution, consentStorageKey, openPrivacySettingsEvent, trackEvent, type ConsentPreferences, updateGoogleConsent } from "@/lib/analytics";
import { useSiteSettings } from "@/components/settings/SiteSettingsContext";
import { publicInterfaceCopy } from "@/lib/public-interface-i18n";
import { captureReferralAttribution } from "@/lib/referral-attribution";

const gaId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;
const gtmId = process.env.NEXT_PUBLIC_GTM_ID;
const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
const adsId = process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_ID;

export default function AnalyticsProvider() {
  const pathname = usePublicPathname();
  const privateRoute = ["/supplier", "/ticket", "/waiver"].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  const [preferences, setPreferences] = useState<ConsentPreferences | null>(null);
  // Wait for the stored choice, so returning visitors never see the banner flash.
  const [consentChecked, setConsentChecked] = useState(false);
  const [reopened, setReopened] = useState(false);
  const isInitialPath = useRef(true);
  const hasConfiguredAfterConsent = useRef(false);

  useEffect(() => {
    if(privateRoute) return;
    let stored: ConsentPreferences | null = null;
    try { stored = JSON.parse(localStorage.getItem(consentStorageKey) || "null"); } catch { stored = null; }
    captureLandingAttribution(stored);
    const hadReferral = new URLSearchParams(window.location.search).has("ref");
    captureReferralAttribution();
    if (hadReferral) trackEvent("referral_link_opened");
    const timeout = window.setTimeout(() => { setPreferences(stored); setConsentChecked(true); }, 0);
    return () => window.clearTimeout(timeout);
  }, [privateRoute]);

  useEffect(() => {
    const reopen = () => setReopened(true);
    window.addEventListener(openPrivacySettingsEvent, reopen);
    return () => window.removeEventListener(openPrivacySettingsEvent, reopen);
  }, []);

  useEffect(() => {
    if(privateRoute) return;
    if (isInitialPath.current) {
      isInitialPath.current = false;
      return;
    }
    if (gaId) window.gtag?.("config", gaId, {
      page_path: `${pathname}${window.location.search}`,
      page_location: window.location.href,
    });
  }, [pathname,privateRoute]);

  useEffect(() => {
    if (privateRoute || !preferences) return;
    captureLandingAttribution(preferences);
    updateGoogleConsent(preferences);
    if (preferences.analytics && gaId && !hasConfiguredAfterConsent.current) {
      window.gtag?.("config", gaId, {
        page_path: `${pathname}${window.location.search}`,
        page_location: window.location.href,
      });
      hasConfiguredAfterConsent.current = true;
    }
    if (preferences.analytics && gtmId) {
      window.dataLayer?.push({ "gtm.start": new Date().getTime(), event: "gtm.js" });
    }
  }, [preferences, pathname,privateRoute]);

  function save(next: ConsentPreferences) {
    localStorage.setItem(consentStorageKey, JSON.stringify(next));
    setPreferences(next);
    setReopened(false);
  }

  if(privateRoute) return null;
  const googleTagId = gaId || adsId;
  return <>
    {googleTagId ? <Script id="google-consent-default" strategy="afterInteractive">{`window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};window.gtag("consent","default",{"ad_storage":"denied","ad_user_data":"denied","ad_personalization":"denied","analytics_storage":"denied","wait_for_update":500});window.gtag("js",new Date());${gaId ? `window.gtag("config","${gaId}");` : ""}${adsId ? `window.gtag("config","${adsId}");` : ""}`}</Script> : null}
    {googleTagId ? <Script id="google-tag" src={`https://www.googletagmanager.com/gtag/js?id=${googleTagId}`} strategy="afterInteractive" /> : null}
    {preferences?.analytics && gtmId ? <Script id="google-tag-manager" src={`https://www.googletagmanager.com/gtm.js?id=${gtmId}`} strategy="afterInteractive" /> : null}
    {preferences?.marketing && pixelId ? <Script id="meta-pixel" strategy="afterInteractive">{`!function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');fbq('init','${pixelId}');fbq('track','PageView');`}</Script> : null}
    {consentChecked && (!preferences || reopened) ? <CookieBanner initial={preferences} onSave={save} /> : null}
  </>;
}

function CookieBanner({ initial, onSave }: { initial: ConsentPreferences | null; onSave: (preferences: ConsentPreferences) => void }) {
  const { language } = useSiteSettings();
  const copy = publicInterfaceCopy[language];
  // Optional categories start unticked: consent has to be an active choice.
  const [customising, setCustomising] = useState(Boolean(initial));
  const [analytics, setAnalytics] = useState(initial?.analytics ?? false);
  const [marketing, setMarketing] = useState(initial?.marketing ?? false);
  const buttonClass = "min-h-11 rounded-full border px-4 text-sm font-bold transition";
  return (
    <section role="region" aria-labelledby="cookie-preferences-title" dir={language === "ar" ? "rtl" : "ltr"} className="fixed inset-x-3 bottom-[calc(4.75rem+0.75rem+env(safe-area-inset-bottom))] z-100 mx-auto max-w-4xl rounded-2xl border border-line bg-white p-4 shadow-2xl xl:bottom-4">
      <div className="lg:flex lg:items-center lg:gap-6">
        <div className="min-w-0 flex-1">
          <h2 id="cookie-preferences-title" className="sr-only">{copy.cookieTitle}</h2>
          <p className="text-[13px] leading-5 text-muted">{copy.cookieText}{" "}
            {customising ? null : <button type="button" onClick={() => setCustomising(true)} className="font-bold text-ocean-dark underline underline-offset-2">{copy.cookieCustomise}</button>}
          </p>
          {customising ? <fieldset className="mt-2 flex flex-wrap gap-x-5 text-sm font-semibold text-ink">
            <legend className="sr-only">{copy.optionalCookies}</legend>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-4 accent-ocean-dark" checked={analytics} onChange={(event) => setAnalytics(event.target.checked)} /> {copy.analytics}</label>
            <label className="flex min-h-11 items-center gap-2"><input type="checkbox" className="size-4 accent-ocean-dark" checked={marketing} onChange={(event) => setMarketing(event.target.checked)} /> {copy.marketing}</label>
          </fieldset> : null}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 lg:mt-0 lg:flex">
          <button type="button" onClick={() => onSave({ analytics: false, marketing: false })} className={`${buttonClass} border-ocean-dark text-ocean-dark hover:bg-ocean-tint`}>{copy.reject}</button>
          <button type="button" onClick={() => onSave({ analytics: true, marketing: true })} className={`${buttonClass} border-ocean-dark bg-ocean-dark text-white hover:brightness-110`}>{copy.accept}</button>
          {customising ? <button type="button" onClick={() => onSave({ analytics, marketing })} className={`${buttonClass} col-span-2 border-line text-ink hover:border-ocean`}>{copy.save}</button> : null}
        </div>
      </div>
    </section>
  );
}
