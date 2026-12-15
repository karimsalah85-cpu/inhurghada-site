import type { BlogPost } from "@/data/blog-posts";
import type { Locale } from "@/lib/i18n";

// Keep this small registry safe to use in the client-side language switcher.
export const translatedBlogSlugs = [
  "egypt-visa-guide-2026",
  "best-snorkeling-tours-in-hurghada-for-beginners",
  "best-desert-safari-tours-for-adrenaline-junkies-in-hurghada",
  "hurghada-to-luxor-day-trip-what-to-expect-in-2026",
] as const;

export type TranslatedBlogSlug = (typeof translatedBlogSlugs)[number];

// Translated into German and Russian only; other locales keep linking to English.
export const germanRussianBlogSlugs = [
  "red-sea-excursions-from-hurghada-guide",
  "private-airport-transfers-in-hurghada-a-practical-guide",
  "hurghada-to-cairo-day-trip-is-it-worth-it",
  "hurghada-airport-transfer-times-by-resort-area",
  "best-orange-bay-day-trips-from-hurghada",
  "snorkeling-trips-for-non-swimmers-in-hurghada",
  "red-sea-water-temperature-by-month",
] as const;

export type GermanRussianBlogSlug = (typeof germanRussianBlogSlugs)[number];

export type BlogTranslation = Partial<Pick<BlogPost, "title" | "metaDescription" | "intro" | "sections" | "faqs">>;

export function hasBlogTranslation(slug: string, locale: Locale) {
  return locale === "en"
    || translatedBlogSlugs.some((translated) => translated === slug)
    || ((locale === "de" || locale === "ru") && germanRussianBlogSlugs.some((translated) => translated === slug));
}

export function blogPath(slug: string, locale: Locale = "en") {
  const prefix = locale !== "en" && hasBlogTranslation(slug, locale) ? `/${locale}` : "";
  return `${prefix}/blog/${slug}`;
}
