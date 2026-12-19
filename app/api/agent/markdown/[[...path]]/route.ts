import { NextRequest, NextResponse } from "next/server";
import { getLiveTours } from "@/lib/live-content";
import { localizeTour } from "@/lib/tour-localization";
import { localePath, locales, type Locale } from "@/lib/i18n";
import { siteUrl } from "@/lib/seo";
import { tourIndexMarkdown, tourToMarkdown } from "@/lib/tour-markdown";

// Markdown twins of the homepage, the tour list and each tour page. The proxy
// rewrites `Accept: text/markdown` requests and `.md` URLs here.
export const dynamic = "force-dynamic";

const markdown = (body: string, status = 200) => new NextResponse(body, {
  status,
  headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400", "X-Robots-Tag": "noindex", Vary: "Accept" },
});

export async function GET(_request: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const parts = ((await params).path || []).join("/").replace(/\.md$/, "").split("/").filter(Boolean);
  const locale: Locale = (locales as readonly string[]).includes(parts[0]) ? (parts.shift() as Locale) : "en";
  if (parts[0] === "index") parts.shift();
  const tours = await getLiveTours();
  if (!parts.length || (parts.length === 1 && parts[0] === "tours")) {
    return markdown(tourIndexMarkdown(tours.map((tour) => localizeTour(tour, locale)), `${siteUrl}${locale === "en" ? "" : `/${locale}`}`));
  }
  if (parts.length === 2 && parts[0] === "tours" && /^[a-z0-9-]{1,100}$/.test(parts[1])) {
    const tour = tours.find((item) => item.slug === parts[1]);
    if (tour) return markdown(tourToMarkdown(localizeTour(tour, locale), `${siteUrl}${localePath(locale, `/tours/${tour.slug}`)}`));
  }
  return markdown(`# Not found\n\nNo page here. See the tour list: ${siteUrl}/tours.md\n`, 404);
}
