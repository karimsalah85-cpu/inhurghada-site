import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { blogPosts } from "@/data/blog-posts";
import { tours } from "@/data/tours";
import BlogBody, { groupBlogParagraphs } from "@/components/blog/BlogBody";
import BlogInlineText from "@/components/blog/BlogInlineText";
import { germanRussianBlogSlugs, hasBlogTranslation } from "@/lib/blog-languages";
import { blogLanguageAlternates, localizeBlogPost } from "@/lib/blog-localization";
import { germanBlogTranslations } from "@/lib/blog-localization-de";
import { russianBlogTranslations } from "@/lib/blog-localization-ru";
import { localeSwitchPath } from "@/lib/i18n";
import { blogMetaTitle } from "@/lib/seo";

const bySlug = new Map(blogPosts.map((post) => [post.slug, post]));
const text = (post: { intro?: string; sections?: { heading: string; body: string[] }[]; faqs?: { question: string; answer: string }[] }) =>
  [post.intro, ...post.sections!.flatMap((s) => [s.heading, ...s.body]), ...post.faqs!.flatMap((f) => [f.question, f.answer])].join("\n");
const numbers = (post: Parameters<typeof text>[0]) => [...text(post).replace(/\]\([^)]*\)/g, "]").matchAll(/\d+(?:[.,:]\d+)?/g)].map((m) => m[0].replace(",", ".")).sort();

describe("German and Russian articles", () => {
  it.each(germanRussianBlogSlugs)("%s is complete in both languages", (slug) => {
    const english = bySlug.get(slug)!;
    expect(english).toBeDefined();
    for (const [locale, t] of [["de", germanBlogTranslations[slug]], ["ru", russianBlogTranslations[slug]]] as const) {
      expect(t.sections).toHaveLength(english.sections.length);
      expect(t.faqs).toHaveLength(english.faqs.length);
      expect(t.title!.length).toBeLessThanOrEqual(58);
      expect(t.metaDescription!.length).toBeGreaterThanOrEqual(110);
      expect(t.metaDescription!.length).toBeLessThanOrEqual(155);
      expect(text(t)).not.toContain("byryze");
      for (const [, href] of text(t).matchAll(/\]\(([^)]+)\)/g)) {
        expect(href.startsWith(`/${locale}/`), href).toBe(true);
        const [, , area, target] = href.split("/");
        if (area === "blog") expect(hasBlogTranslation(target, locale) && bySlug.has(target), href).toBe(true);
        if (area === "tours") expect(tours.some((tour) => tour.slug === target), href).toBe(true);
      }
      const related = localizeBlogPost(english, locale).relatedTourSlugs;
      expect(related.length).toBeGreaterThan(0);
      expect(related.every((tour) => tours.some((item) => item.slug === tour))).toBe(true);
    }
    const [de, ru] = [germanBlogTranslations[slug], russianBlogTranslations[slug]];
    expect(de.sections!.map((s) => s.body.length)).toEqual(ru.sections!.map((s) => s.body.length));
  });

  it("states the same temperatures, distances and times in both languages", () => {
    for (const slug of ["red-sea-water-temperature-by-month", "hurghada-airport-transfer-times-by-resort-area"] as const) {
      const rows = (t: (typeof germanBlogTranslations)[typeof slug]) => t.sections![1].body.filter((line) => line.startsWith("|")).map((line) => line.match(/\d+/g));
      expect(rows(germanBlogTranslations[slug])).toEqual(rows(russianBlogTranslations[slug]));
      expect(numbers(germanBlogTranslations[slug]).length).toBeGreaterThan(20);
    }
  });

  it("does not expose the articles in languages without a translation", () => {
    const slug = germanRussianBlogSlugs[0];
    expect(Object.keys(blogLanguageAlternates(slug)).sort()).toEqual(["de", "en", "ru", "x-default"]);
    expect(hasBlogTranslation(slug, "ar")).toBe(false);
    expect(localeSwitchPath(`/de/blog/${slug}`, "ru")).toBe(`/ru/blog/${slug}`);
    expect(localeSwitchPath(`/de/blog/${slug}`, "ar")).toBe(`/blog/${slug}`);
  });
});

describe("article formatting", () => {
  it("renders stored table lines and bullets as tables and lists", () => {
    const html = renderToStaticMarkup(<BlogBody paragraphs={["Before", "| A | B |", "|---|---|", "| 1 | [x](/tours) |", "After", "• one", "• two"]} />);
    expect(html).toContain("<table");
    expect(html).toContain('href="/tours"');
    expect(html.match(/<li>/g)).toHaveLength(2);
    expect(html).not.toContain("|");
    expect(html).not.toContain("•");
  });

  it("leaves no raw table lines in any published article", () => {
    const raw = blogPosts.flatMap((post) => post.sections.flatMap((section) => groupBlogParagraphs(section.body)
      .filter((block) => block.type === "text" && /^\|.*\|$/.test(block.text)).map(() => post.slug)));
    expect(raw).toEqual([]);
  });

  it("keeps publisher-hosted article links on this site, with no unknown targets", () => {
    const html = renderToStaticMarkup(<BlogInlineText text="[a](https://dailyredsea.byryze.com/red-sea-water-temperature-by-month)" />);
    expect(html).toContain('href="/blog/red-sea-water-temperature-by-month"');
    const broken = new Set<string>();
    for (const post of blogPosts) for (const line of [post.intro, ...post.sections.flatMap((s) => s.body)]) {
      if (!line.includes("byryze.com")) continue;
      for (const [, href] of renderToStaticMarkup(<BlogInlineText text={line} />).matchAll(/href="\/blog\/([^"]+)"/g)) if (!bySlug.has(href)) broken.add(href);
    }
    expect([...broken]).toEqual([]);
  });
});

describe("article titles", () => {
  it("keeps the brand only when it fits in full", () => {
    expect(blogMetaTitle("Температура воды в Хургаде по месяцам")).toBe("Температура воды в Хургаде по месяцам | Daily Red Sea");
    expect(blogMetaTitle("Orange Bay Hurghada: Welcher Ausflug lohnt sich?")).toBe("Orange Bay Hurghada: Welcher Ausflug lohnt sich?");
  });
});
