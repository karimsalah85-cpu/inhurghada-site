import { describe, expect, it } from "vitest";
import { tours } from "@/data/tours";
import { destinations } from "@/lib/destinations";
import { locales } from "@/lib/i18n";
import { destinationGuideMeta, localizedCategoryDescription, localizedHubMeta } from "@/lib/localized-page-meta";
import { notFoundHtml } from "@/lib/not-found-html";
import { normalizeMetaDescription, normalizeMetaTitle } from "@/lib/seo";
import { normalizePublicPathname } from "@/lib/use-public-pathname";
import { sortFeaturedTours } from "@/lib/tour-order";

const translated = locales.filter((locale) => locale !== "en");

describe("translated page metadata", () => {
  it("gives every translated hub and guide its own untruncated title and description", () => {
    for (const locale of locales) {
      const entries = [
        ...["tours", "blog", "faq"].map((kind) => localizedHubMeta(kind, locale)).filter((entry) => entry !== undefined),
        ...destinations.map((destination) => destinationGuideMeta(destination.slug, locale, destination.name)),
      ];
      expect(new Set(entries.map((entry) => entry.title)).size).toBe(entries.length);
      expect(new Set(entries.map((entry) => entry.description)).size).toBe(entries.length);
      for (const entry of entries) {
        expect(normalizeMetaTitle(entry.title, locale)).not.toContain("…");
        expect(normalizeMetaDescription(entry.description, "", locale)).toBe(entry.description);
      }
    }
  });

  it("does not fall back to English category descriptions", () => {
    for (const locale of translated) expect(localizedCategoryDescription("X", "Y", locale)).not.toContain("Compare");
  });
});

describe("not found page", () => {
  it("answers in the language of the URL and never echoes the path", () => {
    expect(notFoundHtml("/ar/<script>")).toContain('lang="ar" dir="rtl"');
    expect(notFoundHtml("/ar/<script>")).not.toContain("<script>");
    expect(notFoundHtml("/de/x")).toContain('href="/de/tours"');
    expect(notFoundHtml("/constructor/x")).toContain('lang="en"');
  });
});

describe("featured order", () => {
  it("leads with Orange Bay and keeps every trip", () => {
    const sorted = sortFeaturedTours(tours);
    expect(sorted[0].slug).toBe("orange-bay");
    expect(sorted).toHaveLength(tours.length);
  });
});

describe("public pathname", () => {
  it("treats the regenerated homepage path as the homepage", () => {
    expect(["/index", "", null, "/"].map(normalizePublicPathname)).toEqual(["/", "/", "/", "/"]);
    expect(normalizePublicPathname("/ar/tours")).toBe("/ar/tours");
  });
});
