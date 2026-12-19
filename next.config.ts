import type { NextConfig } from "next";
import { pdfHeroAssetPaths } from "./lib/pdf/hero-image";

const pdfAssets = ["./assets/fonts/**/*", "./public/brand/dailyredsea-wordmark*.png", ...pdfHeroAssetPaths];
import { assertDeploymentEnvironment } from "./lib/environment";

assertDeploymentEnvironment(process.env);

const quarantinedTourismImages = [
  "karnak-temple.jpg", "hurghada-desert-camel-profile.jpeg", "speedboat-shallow-water.jpeg", "hurghada-island-calm-sunset.jpeg", "orange-bay.jpeg", "hero.jpg", "hurghada-desert-camel-closeup.jpeg", "speedboat-cruise.jpeg", "senzo-transfer.jpg", "hurghada-snorkeling-sandy-seabed.jpeg", "desert-safari.jpg", "hurghada-island-family-sunset.jpeg", "hurghada-airport-transfer.jpg", "hurghada-island-beach-loungers.jpeg", "luxor-karnak-columns.jpeg", "hurghada-red-sea-coral-reef.jpeg", "transfer.jpg", "full-day-snorkeling.jpg", "luxor-day-trip.jpg", "scuba-diving.jpg", "hurghada-red-sea-scuba-diver.jpeg", "mahmya-island-boats-sunset.jpeg", "hurghada-desert-quad-tour.jpeg", "speedboat-guests.jpeg", "full-day-diving.jpg", "mahmya-island.jpg", "hurghada-snorkeling-reef-panorama.jpeg", "speedboat-orange-bay-branded.png", "speedboat-aerial.jpeg", "hurghada-island-sunset-sandals.jpeg", "quad-safari-sunset.jpg",
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: { formats: ["image/avif", "image/webp"], qualities: [62, 75], minimumCacheTTL: 2678400 },
  // createInvoicePdf reads the embedded Noto TTFs and the brand wordmark PNG
  // through process.cwd()-relative paths that @vercel/nft cannot trace, so pin
  // both into the serverless bundle for every route that renders a PDF.
  // (PDFKit's own "#standard-fonts/*" AFM imports are sidestepped in code via `font: ""`.)
  outputFileTracingIncludes: {
    "/api/cron/admin-automation": pdfAssets,
    "/api/bookings": pdfAssets,
    "/api/invoices/*": pdfAssets,
    "/api/admin/bookings/**": pdfAssets,
    "/api/admin/reports": pdfAssets,
    "/api/admin/finance/suppliers/**": pdfAssets,
  },
  async redirects() {
    return [
      ...quarantinedTourismImages.map((file) => ({ source: `/images/${file}`, destination: "/images/placeholders/sea-activity.svg", permanent: false })),
      ...["/partners", "/partner", "/supplier", "/suppliers", "/list-your-tours"].map((source) => ({ source, destination: "/become-a-partner", permanent: true })),
      ...["/ar/partners", "/ar/supplier"].map((source) => ({ source, destination: "/ar/become-a-partner", permanent: true })),
      // The partner sign-up exists in English and Arabic only; other languages open the English page.
      ...["de", "ru", "pl", "zh", "it"].map((locale) => ({ source: `/${locale}/become-a-partner`, destination: "/become-a-partner", permanent: true })),
      {
        source: "/lander",
        destination: "/",
        permanent: true,
      },
      {
        source: "/tours/transfer-to-and-from-senzo-mall",
        destination: "/tours/senzo-transfer",
        permanent: true,
      },
      {
        source: "/:path*",
        has: [{ type: "host", value: "www.dailyredsea.com" }],
        destination: "https://dailyredsea.com/:path*",
        permanent: true,
      },
    ];
  },
  async headers() {
    // The shared root layout renders lang="en" and corrects it before paint, so tell
    // crawlers that do not run scripts which language a translated page is in.
    const contentLanguages = ["ar", "de", "ru", "pl", "zh", "it"].map((locale) => ({
      source: `/${locale}/:path*`,
      headers: [{ key: "Content-Language", value: locale }],
    }));
    return [...contentLanguages, {
      source: "/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com https://googleads.g.doubleclick.net https://connect.facebook.net; connect-src 'self' https://*.supabase.co https://www.google-analytics.com https://region1.google-analytics.com https://www.googletagmanager.com https://www.googleadservices.com https://www.google.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://graph.facebook.com; frame-src https://td.doubleclick.net https://www.googletagmanager.com https://www.google.com; font-src 'self' data:; upgrade-insecure-requests" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      ],
    }];
  },
};

export default nextConfig;
