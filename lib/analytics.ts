import { toMetaEvent } from "@/lib/meta-events";

export type AnalyticsEventName =
  | "page_view"
  | "tour_view"
  | "search"
  | "booking_start"
  | "booking_complete"
  | "gift_request_open"
  | "gift_request_submit"
  | "whatsapp_click"
  | "google_review_click"
  | "phone_click"
  | "email_click"
  | "share_opened"
  | "share_completed"
  | "share_native"
  | "share_whatsapp"
  | "share_copy_link"
  | "share_email"
  | "shared_link_opened"
  | "date_selected"
  | "time_selected"
  | "travelers_changed"
  | "add_to_cart"
  | "checkout_started"
  | "checkout_validation_error"
  | "empty_checkout_recovery"
  | "transfer_quote_started"
  | "transfer_route_selected"
  | "transfer_passengers_changed"
  | "transfer_vehicle_allocated"
  | "transfer_quote_generated"
  | "transfer_manual_quote_requested"
  | "transfer_booking_submitted"
  | "referral_program_viewed"
  | "referral_link_copied"
  | "referral_shared_whatsapp"
  | "referral_pending_review"
  | "referral_rejected"
  | "referral_link_opened"
  | "referral_discount_applied"
  | "referred_booking_created"
  | "referral_qualified"
  | "referral_reward_earned"
  | "referral_reward_redeemed"
  | "referral_shared";

export type AnalyticsEventData = Record<string, string | number | boolean | undefined>;

export type ConsentPreferences = { analytics: boolean; marketing: boolean };

export const consentStorageKey = "daily-red-sea-cookie-consent";
/** Dispatched by the footer link so visitors can change or withdraw consent at any time. */
export const openPrivacySettingsEvent = "daily-red-sea:open-privacy-settings";

const attributionStorageKey = "daily-red-sea-attribution";
const attributionKeys = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid", "gclid", "gbraid", "wbraid"] as const;
let landingAttribution: AnalyticsEventData = {};

export function captureLandingAttribution(preferences: ConsentPreferences | null = null) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  const current = Object.fromEntries(attributionKeys.flatMap((key) => {
    const value = params.get(key)?.trim();
    return value ? [[key, value]] : [];
  }));
  if (Object.keys(current).length) landingAttribution = current;
  if (preferences?.analytics || preferences?.marketing) {
    try {
      if (!Object.keys(landingAttribution).length) {
        landingAttribution = JSON.parse(window.sessionStorage.getItem(attributionStorageKey) || "{}") as AnalyticsEventData;
      } else {
        window.sessionStorage.setItem(attributionStorageKey, JSON.stringify(landingAttribution));
      }
    } catch {
      // Attribution persistence is optional; event delivery must continue.
    }
  }
}

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    fbq?: (...args: unknown[]) => void;
  }
}

function consent(): ConsentPreferences | null {
  if (typeof window === "undefined") return null;
  try {
    return JSON.parse(window.localStorage.getItem(consentStorageKey) || "null") as ConsentPreferences | null;
  } catch {
    return null;
  }
}

function eventId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function ensureGoogleTag(): NonNullable<Window["gtag"]> {
  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function gtag() {
    // Google Tag's loader expects the native Arguments object, not a copied array.
    // eslint-disable-next-line prefer-rest-params
    window.dataLayer?.push(arguments);
  };
  return window.gtag;
}


function adsLabel(event: AnalyticsEventName) {
  const labels: Partial<Record<AnalyticsEventName, string | undefined>> = {
    booking_complete: process.env.NEXT_PUBLIC_GOOGLE_ADS_BOOKING_CONVERSION_LABEL,
    whatsapp_click: process.env.NEXT_PUBLIC_GOOGLE_ADS_WHATSAPP_CONVERSION_LABEL,
    phone_click: process.env.NEXT_PUBLIC_GOOGLE_ADS_PHONE_CONVERSION_LABEL,
    email_click: process.env.NEXT_PUBLIC_GOOGLE_ADS_EMAIL_CONVERSION_LABEL,
  };
  return labels[event];
}

export function updateGoogleConsent(preferences: ConsentPreferences) {
  if (typeof window === "undefined") return;
  const gtag = ensureGoogleTag();
  gtag("consent", "update", {
    analytics_storage: preferences.analytics ? "granted" : "denied",
    ad_storage: preferences.marketing ? "granted" : "denied",
    ad_user_data: preferences.marketing ? "granted" : "denied",
    ad_personalization: preferences.marketing ? "granted" : "denied",
  });
}

export function trackEvent(event: AnalyticsEventName, data: AnalyticsEventData = {}) {
  const preferences = consent();
  // Keep Google events flowing as anonymous consent-mode pings until a visitor makes a choice.
  if (typeof window === "undefined") return;

  const id = eventId();
  const cleanData = {
    ...landingAttribution,
    ...Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined)),
  };
  const gtag = ensureGoogleTag();
  gtag("event", event, { ...cleanData, event_id: id });

  // A successful cash-on-arrival request is a lead, not collected revenue.
  // Keep booking_complete for existing internal reports; never emit purchase here.
  if (event === "booking_complete") {
    gtag("event", "generate_lead", { ...cleanData, event_id: id });
  }
  // Only the actual checkout transition gets the standard GA4 event.
  // booking_start also fires on navigation clicks and is not equivalent.
  if (event === "checkout_started") {
    gtag("event", "begin_checkout", { ...cleanData, event_id: id });
  }

  if (!preferences?.marketing) return;

  const metaEvent = toMetaEvent(event, cleanData);
  if (metaEvent) {
    window.fbq?.("track", metaEvent, cleanData, { eventID: id });
    void fetch("/api/analytics/meta", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ event, eventId: id, data: cleanData }),
      keepalive: true,
    }).catch(() => undefined);
  }

  const googleAdsId = process.env.NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_ID;
  const label = adsLabel(event);
  if (googleAdsId && label) {
    gtag("event", "conversion", {
      send_to: `${googleAdsId}/${label}`,
      ...(typeof cleanData.value === "number" && Number.isFinite(cleanData.value) && cleanData.value >= 0 && typeof cleanData.currency === "string"
        ? { value: cleanData.value, currency: cleanData.currency }
        : event !== "booking_complete" ? { value: 1, currency: "EGP" } : {}),
      // Contact clicks carry no price; match the Google Ads account (EGP, value 1) so each counts as 1.
      ...(typeof cleanData.transaction_id === "string" && cleanData.transaction_id.trim()
        ? { transaction_id: cleanData.transaction_id } : {}),
    });
  }
}
