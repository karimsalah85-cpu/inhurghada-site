import { isLocale } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n";

const publicRouteRoots = new Set([
  "about", "become-a-partner", "admin", "api", "blog", "booking", "cart", "checkout", "contact",
  "destinations", "faq", "hurghada", "jeddah", "marsa-alam", "privacy-policy", "referrals", "reviews",
  "supplier", "terms-conditions", "ticket", "tours", "transfers", "waiver", "your-guide",
]);

const publicFiles = new Set(["/favicon.ico", "/llms.txt", "/robots.txt", "/sitemap.xml", "/manifest.webmanifest"]);

/**
 * Real files served from `/public` and framework metadata routes. The proxy lets
 * these through untouched — no redirects, no auth-cookie refresh, no soft-404
 * guard. Anything NOT listed here that carries a file extension is treated as a
 * missing resource and gets a clean 404 (see isKnownApplicationPath), so we never
 * serve a 200 HTML shell for `/whatever.png`.
 */
const staticAssetFiles = new Set([
  "/favicon.ico", "/favicon-16x16.png", "/favicon-32x32.png",
  "/icon.svg", "/icon-192.png", "/icon-512.png", "/icon-512-maskable.png",
  "/apple-touch-icon.png", "/og-image.svg", "/llms.txt",
  "/file.svg", "/globe.svg", "/next.svg", "/vercel.svg", "/window.svg",
  "/robots.txt", "/sitemap.xml", "/manifest.webmanifest",
]);

export function isStaticAssetPath(pathname: string) {
  return staticAssetFiles.has(pathname)
    || /^\/(?:images|brand|vendor)\//.test(pathname)
    || pathname.startsWith("/.well-known/");
}

/** Rejects unknown catch-all roots before Next.js starts streaming a soft-404 response. */
export function isKnownApplicationPath(pathname: string) {
  if (pathname === "/" || publicFiles.has(pathname) || pathname.startsWith("/.well-known/")) return true;
  const parts = pathname.split("/").filter(Boolean);
  const hasLocalePrefix = Boolean(parts[0] && isLocale(parts[0]));
  if (hasLocalePrefix) parts.shift();
  if (!parts.length) return hasLocalePrefix;
  if (!publicRouteRoots.has(parts[0])) return false;
  // There are no dynamic routes below the transfer hub. Reject unknown nested
  // paths before App Router streaming can turn notFound() into an HTTP 200.
  if (parts[0] === "become-a-partner") return parts.length === 1;
  if (parts[0] === "transfers") return parts.length === 1;
  // Signed trip tickets live only at /ticket/<token>, without a locale prefix.
  if (parts[0] === "ticket") return !hasLocalePrefix && parts.length === 2;
  // Signed supplier booking-request links live only at /supplier/<token>.
  if (parts[0] === "supplier") return !hasLocalePrefix && parts.length === 2;
  // Signed diving-waiver links live only at /waiver/<token>.
  if (parts[0] === "waiver") return !hasLocalePrefix && parts.length === 2;
  return true;
}

const canonicalAliases: Record<string, string> = {
  "/hurghada-tours": "/hurghada/excursions",
  "/tours/orange-bay-boat-trip-hurghada": "/tours/orange-bay",
  "/tours/snorkeling-trip-hurghada": "/tours/full-day-snorkeling",
  "/tours/scuba-diving-hurghada": "/tours/full-day-diving",
  "/tours/desert-safari-hurghada": "/tours/safari",
  "/tours/luxor-day-trip-from-hurghada": "/tours/luxor-private-day-trip",
  "/tours/mahmya-island-boat-trip": "/tours/mahmya-island",
  // Retired private speedboat products (unlisted in data/tours.ts); send visitors and old links
  // to the private speedboat trip that is still sold. Remove an entry if its trip is relisted.
  "/tours/orange-bay-full-day-speedboat": "/tours/orange-bay-half-day-speedboat",
  "/tours/magawish-speedboat": "/tours/orange-bay-half-day-speedboat",
  "/transfers/hurghada-airport-transfer": "/tours/hurghada-airport-transfer",
  "/transfers/hurghada-to-makadi-bay": "/transfers",
  "/transfers/hurghada-to-el-gouna": "/transfers",
  "/transfers/hurghada-to-soma-bay": "/transfers",
  "/transfers/hurghada-to-sahl-hasheesh": "/transfers",
};

/** Resolves known historical/discovered URLs while preserving the requested locale. */
export function canonicalAliasTarget(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  const locale: Locale = parts[0] && isLocale(parts[0]) ? parts.shift() as Locale : "en";
  const source = `/${parts.join("/")}`;
  const target = canonicalAliases[source];
  return target ? localePath(locale, target) : null;
}
