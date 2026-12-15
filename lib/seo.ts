import type { Metadata } from "next";

export const siteUrl = "https://dailyredsea.com";
export const siteName = "Daily Red Sea";
export const defaultDescription =
  "Book Red Sea tours in Hurghada, Marsa Alam, El Gouna and Jeddah, including diving, boat trips, desert adventures and private transfers with local support.";
// A versioned raster URL lets sharing apps fetch the new artwork instead of
// reusing the old SVG thumbnail. Keep the 1200×630 dimensions in app/layout.tsx.
export const defaultSocialImage = "/brand/dailyredsea-social-v2.jpg";
export const localizedDefaultDescriptions: Record<"en" | "ar" | "de" | "ru" | "pl" | "zh" | "it", string> = {
  en: defaultDescription,
  ar: "احجز رحلات الغردقة البحرية والسنوركلينج والغوص والسفاري الصحراوي والتنقلات الخاصة مع أسعار واضحة ودعم محلي.",
  de: "Buche Bootstouren, Schnorcheln, Tauchen, Wüstensafaris und private Transfers in Hurghada mit klaren Preisen und lokaler Betreuung.",
  ru: "Бронируйте морские прогулки, сноркелинг, дайвинг, сафари и частные трансферы в Хургаде с понятными ценами и местной поддержкой.",
  pl: "Rezerwuj rejsy, snorkeling, nurkowanie, safari i prywatne transfery w Hurghadzie z jasnymi cenami i lokalnym wsparciem.",
  zh: "预订赫尔格达游船、浮潜、深潜、沙漠探险和私人接送，价格透明并提供本地支持。",
  it: "Prenota gite in barca, snorkeling, immersioni, safari nel deserto e transfer privati a Hurghada, con prezzi chiari e assistenza locale.",
};

type PageMetadataInput = {
  title: string;
  description: string;
  path: string;
  image?: string;
  noIndex?: boolean;
  locale?: "en" | "ar" | "de" | "ru" | "pl" | "zh" | "it";
};

export function pageMetadata({
  title,
  description,
  path,
  image = defaultSocialImage,
  noIndex = false,
  locale = "en",
}: PageMetadataInput): Metadata {
  const normalizedTitle = normalizeMetaTitle(title, locale);
  const normalizedDescription = normalizeMetaDescription(description, localizedDefaultDescriptions[locale], locale);
  return {
    title: normalizedTitle,
    description: normalizedDescription,
    alternates: { canonical: path },
    robots: noIndex ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: {
      title: normalizedTitle,
      description: normalizedDescription,
      url: path,
      siteName,
      locale: "en_US",
      type: "website",
      images: [{ url: image, alt: normalizedTitle }],
    },
    twitter: {
      card: "summary_large_image",
      title: normalizedTitle,
      description: normalizedDescription,
      images: [image],
    },
  };
}

export function absoluteUrl(path = "/") {
  return new URL(path, siteUrl).toString();
}

const metadataTitleSuffix = " | Daily Red Sea";

const metadataSupportCopy: Record<"en" | "ar" | "de" | "ru" | "pl" | "zh" | "it", string> = {
  en: "Clear prices, pickup confirmation and local WhatsApp support from Daily Red Sea.",
  ar: "أسعار واضحة وتأكيد الاستلام ودعم محلي عبر واتساب من Daily Red Sea.",
  de: "Klare Preise, bestätigte Abholung und lokale WhatsApp-Betreuung von Daily Red Sea.",
  ru: "Понятные цены, подтверждённый трансфер и местная поддержка в WhatsApp от Daily Red Sea.",
  pl: "Jasne ceny, potwierdzony odbiór i lokalne wsparcie WhatsApp od Daily Red Sea.",
  zh: "价格透明、接送确认，并由 Daily Red Sea 提供 WhatsApp 本地支持。",
  it: "Prezzi chiari, conferma del prelievo e assistenza locale via WhatsApp con Daily Red Sea.",
};

function shortenMetadata(value: string, maxLength: number) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  const cut = normalized.slice(0, maxLength - 1);
  const boundary = cut.lastIndexOf(" ");
  const safeCut = boundary > maxLength * 0.55 ? cut.slice(0, boundary) : cut;
  return `${safeCut.trim()}…`;
}

/** Keeps route titles between the audit minimum and maximum without relying on a root title template. */
export function normalizeMetaTitle(value: string, locale: "en" | "ar" | "de" | "ru" | "pl" | "zh" | "it" = "en") {
  void locale; // Retained for callers; the brand suffix is destination-neutral.
  let title = value.replace(/\s+/g, " ").trim();
  if (title.length < 30) title = `${title}${metadataTitleSuffix}`;
  return shortenMetadata(title.replace(/[|,:;–—-]+$/u, "").trim(), 58);
}

/** Adds the brand to an article title only when it fits without being cut off. */
export function blogMetaTitle(title: string) {
  const branded = `${title} | ${siteName}`;
  return branded.length <= 58 ? branded : title;
}

/** Makes short or inherited descriptions useful while capping them at a search-friendly length. */
export function normalizeMetaDescription(
  value: string,
  fallback = defaultDescription,
  locale: "en" | "ar" | "de" | "ru" | "pl" | "zh" | "it" = "en",
) {
  let description = value.replace(/\s+/g, " ").trim() || fallback.trim();
  if (description.length < 90) {
    description = `${description} ${fallback.trim()} ${metadataSupportCopy[locale]}`.trim();
  }
  return shortenMetadata(description, 155);
}
