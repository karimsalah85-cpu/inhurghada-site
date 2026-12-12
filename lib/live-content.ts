import "server-only";
import {marketplaceEnabled} from "@/lib/marketplace";
import { adminCanEditPrice, applyAdminPriceTables, mergeTourPricing, normalizeTourPricing } from "@/lib/tour-pricing";

import { cache } from "react";
import { blogPosts, type BlogPost } from "@/data/blog-posts";
import { tours, type Tour } from "@/data/tours";
import { createAdminClient } from "@/utils/supabase/admin";
import { applyTourCollectionMediaSafety } from "@/lib/tour-media-safety";
import type { Locale } from "@/lib/i18n";

export type TripListingStatus = "active" | "paused" | "unlisted";
type ContentRow = { trip_id?: string | null; slug: string; status: "draft" | "scheduled" | "published" | "archived"; listing_status: TripListingStatus; title: string; excerpt: string | null; body: unknown; seo_title: string | null; seo_description: string | null; featured_image: string | null; published_at: string | null; publish_at: string | null };

async function contentRows(contentType: "tour" | "blog") {
  const client = createAdminClient();
  if (!client) return [];
  const { data, error } = await client.from("content_items").select("slug,trip_id,status,listing_status,title,excerpt,body,seo_title,seo_description,featured_image,published_at,publish_at").eq("content_type", contentType).eq("locale", "en");
  if (error) {
    console.error(`Could not load live ${contentType} content`, error.message);
    return [];
  }
  const rows=(data || []) as ContentRow[];
  if(contentType!=="tour")return rows;
  const {data:mapped,error:mappingError}=await client.from("supplier_listing_resources").select("tour_slug,active");
  if(mappingError)return rows;
  const enabled=await marketplaceEnabled(client);
  const inactive=new Set((mapped||[]).filter(m=>!enabled||!m.active).map(m=>m.tour_slug));
  return rows.filter(row=>!inactive.has(row.slug));
}

function objectBody(row: ContentRow) {
  return row.body && typeof row.body === "object" && !Array.isArray(row.body) ? row.body as Record<string, unknown> : {};
}

export function codeControlledTourFields(fallback: Tour | undefined) {
  if (!fallback?.pricingLockedToCode && !fallback?.boatOptions?.length) return {};
  return {
    ...(fallback.boatOptions?.length ? { boatOptions: fallback.boatOptions } : {}),
    // Single-price trips take their prices from the admin trip editor; currency, schedule
    // and fulfilment below stay fixed in code.
    ...(adminCanEditPrice(fallback) ? {} : {
      price: fallback.price,
      packagePrice: fallback.packagePrice,
      originalPrice: fallback.originalPrice,
      participantPricing: fallback.participantPricing,
    }),
    currency: fallback.currency,
    groupPricing: fallback.groupPricing,
    groupSize: fallback.groupSize,
    entrancePricing: fallback.entrancePricing,
    additionalPackages: fallback.additionalPackages,
    pricingMode: fallback.pricingMode,
    priceUnit: fallback.priceUnit,
    availableTimes: fallback.availableTimes,
    operatingWeekdays: fallback.operatingWeekdays,
    bookingCutoff: fallback.bookingCutoff,
    fulfillmentType: fallback.fulfillmentType,
    departureMarina: fallback.departureMarina,
    bookingMode: fallback.bookingMode,
    // Per-vehicle transfers price, size the vehicle and describe their rules
    // dynamically. The CMS must not pin stale "$10 / Maximum 4 passengers" prose
    // over them, so the customer-facing copy stays code-controlled too.
    ...(fallback.priceUnit === "per vehicle"
      ? {
          description: fallback.description,
          notes: fallback.notes,
          highlights: fallback.highlights,
          included: fallback.included,
          notIncluded: fallback.notIncluded,
          packageName: fallback.packageName,
          packageDescription: fallback.packageDescription,
          packageLabel: fallback.packageLabel,
          seoTitle: fallback.seoTitle,
          metaDescription: fallback.metaDescription,
        }
      : {}),
  } satisfies Partial<Tour>;
}

export type MediaAssetRow = { id: string; public_url: string | null; storage_path: string; alt_text: string | null; focal_x: number | string | null; focal_y: number | string | null };
export type MediaUsageRow = { asset_id: string; owner_key: string; role: string; sort_order: number };
export type MediaLocalizationRow = { asset_id: string; locale: string; alt_text: string | null };

const focal = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 1 ? number : 0.5;
};

export function mergeTourMedia(tourRows: Tour[], usages: MediaUsageRow[], assetRows: MediaAssetRow[], localizations: MediaLocalizationRow[], locale = "en") {
  const assets = new Map(assetRows.map((asset) => [asset.id, asset]));
  const altFor = (asset: MediaAssetRow) => localizations.find((item) => item.asset_id === asset.id && item.locale === locale)?.alt_text || localizations.find((item) => item.asset_id === asset.id && item.locale === "en")?.alt_text || asset.alt_text || undefined;
  return tourRows.map((tour) => {
    const assigned = usages.filter((usage) => usage.owner_key === tour.slug).map((usage) => ({ usage, asset: assets.get(usage.asset_id) })).filter((item): item is { usage: MediaUsageRow; asset: MediaAssetRow } => Boolean(item.asset));
    const featured = assigned.find((item) => item.usage.role === "featured");
    const gallery = assigned.filter((item) => item.usage.role === "gallery").sort((a, b) => a.usage.sort_order - b.usage.sort_order);
    return { ...tour,
      ...(featured ? { image: featured.asset.public_url || featured.asset.storage_path, imageAlt: altFor(featured.asset), imageFocalPoint: { x: focal(featured.asset.focal_x), y: focal(featured.asset.focal_y) } } : {}),
      ...(gallery.length ? { galleryImages: gallery.map(({ asset }) => asset.public_url || asset.storage_path), galleryImageAlts: gallery.map(({ asset }) => altFor(asset) || tour.title), galleryImageFocalPoints: gallery.map(({ asset }) => ({ x: focal(asset.focal_x), y: focal(asset.focal_y) })) } : {}),
    };
  });
}

async function applyTourMedia(tourRows: Tour[], locale = "en") {
  const client = createAdminClient();
  if (!client || !tourRows.length) return tourRows;
  try {
  const slugs = tourRows.map((tour) => tour.slug);
  const { data: usageData, error: usageError } = await client.from("media_usages").select("asset_id,owner_key,role,sort_order").eq("owner_type", "tour").in("owner_key", slugs).in("role", ["featured", "gallery"]).order("sort_order");
  if (usageError || !usageData?.length) return tourRows;
  const usages = usageData as MediaUsageRow[];
  const assetIds = [...new Set(usages.map((usage) => usage.asset_id))];
  const [{ data: assetData, error: assetError }, { data: localizationData }] = await Promise.all([
    client.from("media_assets").select("id,public_url,storage_path,alt_text,focal_x,focal_y").in("id", assetIds).is("archived_at", null),
    client.from("media_asset_localizations").select("asset_id,locale,alt_text").in("asset_id", assetIds).in("locale", [locale, "en"]),
  ]);
  if (assetError) return tourRows;
  const localizations = (localizationData || []) as MediaLocalizationRow[];
  return mergeTourMedia(tourRows, usages, (assetData || []) as MediaAssetRow[], localizations, locale);
  } catch {
    return tourRows;
  }
}

export const getLiveTours = cache(async function getLiveTours(locale: Locale = "en"): Promise<Tour[]> {
  const rows = await contentRows("tour");
  const locallyUnlistedSlugs = new Set(tours.filter((tour) => tour.listingStatus === "unlisted").map((tour) => tour.slug));
  const listedTours = tours.filter((tour) => tour.listingStatus !== "unlisted");
  if (!rows.length) return applyTourCollectionMediaSafety(await applyTourMedia(listedTours, locale), locale);
  const publicRows = rows.filter((row) => !locallyUnlistedSlugs.has(row.slug));
  const managedSlugs = new Set(publicRows.map((row) => row.slug));
  const client=createAdminClient();
  const translations=client&&locale!=="en"?await client.from("content_items").select("slug,locale,title,excerpt,body").eq("content_type","tour").eq("status","published").eq("locale",locale):null;
  const overrides = new Map(publicRows.filter((row) => row.status === "published" && row.listing_status !== "unlisted").map((row) => {
    const fallback = tours.find((tour) => tour.slug === row.slug);
    const body = mergeTourPricing(fallback, objectBody(row));
    return [row.slug, normalizeTourPricing(applyAdminPriceTables({ ...fallback, ...body, slug: row.slug, tripId: row.trip_id || undefined, marketplaceTranslations: Object.fromEntries((translations?.data||[]).filter(t=>t.slug===row.slug).map(t=>[t.locale,{...(t.body as Record<string,unknown>),title:t.title,description:t.excerpt}])), listingStatus: row.listing_status || "active", title: row.title, description: row.excerpt || String(body.description || fallback?.description || ""), image: row.featured_image || String(body.image || fallback?.image || "/images/placeholders/island-trip.svg"), seoTitle: row.seo_title || String(body.seoTitle || ""), metaDescription: row.seo_description || String(body.metaDescription || ""), price: String(body.price || fallback?.price || "0"), rating: String(body.rating || fallback?.rating || "5.0"), location: String(body.location || fallback?.location || "Hurghada, Egypt"), duration: String(body.duration || fallback?.duration || ""), ...codeControlledTourFields(fallback) } as Tour, objectBody(row)))];
  }));
  return applyTourCollectionMediaSafety(await applyTourMedia([...listedTours.filter((tour) => !managedSlugs.has(tour.slug)), ...overrides.values()], locale), locale);
});

export async function getUnavailableTrip(slugs: string[]): Promise<{ slug: string; status: TripListingStatus } | null> {
  const uniqueSlugs = [...new Set(slugs.filter(Boolean))];
  if (!uniqueSlugs.length) return null;
  const client = createAdminClient();
  if (!client) return null;
  const { data, error } = await client.from("content_items").select("slug,status,listing_status").eq("content_type", "tour").eq("locale", "en").in("slug", uniqueSlugs);
  if (error) {
    console.error("Could not verify trip availability", error.message);
    throw new Error("Trip availability could not be verified.");
  }
  const unavailable = (data || []).find((row) => row.status !== "published" || row.listing_status !== "active");
  if (!unavailable) return null;
  return { slug: unavailable.slug, status: unavailable.listing_status === "paused" ? "paused" : "unlisted" };
}

const generatedBlogHeroImages: Record<string, string> = {
  "egypt-visa-guide-2026": "/images/owned/hurghada-airport-flight.png",
  "best-snorkeling-tours-in-hurghada-for-beginners": "/images/owned/red-sea-reef-panorama.jpg",
  "best-desert-safari-tours-for-adrenaline-junkies-in-hurghada": "/images/owned/quad-safari-morning.jpg",
  "how-to-combine-snorkeling-and-desert-safari-in-one-day-trip": "/images/owned/desert-camel-front.jpg",
  "budget-scuba-diving-courses-for-backpackers-in-hurghada": "/images/owned/red-sea-diver-coral.jpg",
  "night-snorkeling-trips-for-adventurous-travelers": "/images/owned/red-sea-coral-closeup.jpg",
  "off-season-excursion-deals-in-hurghada-for-summer-travelers": "/images/owned/speedboat-action-wide.jpg",
  "how-to-arrange-a-custom-multi-day-itinerary-in-hurghada": "/images/owned/red-sea-coast.jpg",
  "full-moon-party-boat-trips-in-hurghada": "/images/owned/hurghada-marina-mosque.jpg",
  "how-to-negotiate-group-rates-for-large-tour-bookings-in-hurghada": "/images/owned/speedboat-guests.jpg",
  "valentine-s-day-excursions-for-couples-in-hurghada": "/images/owned/mahmya-boats-sunset.jpg",
  "halal-friendly-excursions-in-hurghada": "/images/owned/hurghada-glass-bottom-boat.jpg",
  "eid-holiday-excursions-in-hurghada": "/images/owned/mahmya-island-boats-owner.jpg",
  "pre-wedding-photoshoot-desert-safari-package-in-hurghada": "/images/owned/desert-camel-profile.jpg",
  "spring-break-excursions-for-university-groups-in-hurghada": "/images/owned/speedboat-action.jpg",
  "graduation-trip-excursions-for-students-from-hurghada": "/images/owned/speedboat-marina.jpg",
  "hurghada-to-luxor-day-trip-what-to-expect-in-2026": "/images/owned/luxor-branded.jpg",
  "private-airport-transfers-in-hurghada-a-practical-guide": "/images/owned/hurghada-airport-sunset.jpg",
  "liveaboard-diving-safaris-from-hurghada-what-to-know": "/images/owned/red-sea-diver-fish.jpg",
  "hurghada-to-cairo-day-trip-is-it-worth-it": "/images/owned/cairo-giza-day.jpg",
  "private-transfer-to-senzo-mall-hurghada": "/images/owned/senzo-mall.jpg",
  "red-sea-excursions-from-hurghada-guide": "/images/placeholders/sea-activity.svg",
};

function resolveBlogHeroImages(posts: BlogPost[]): BlogPost[] {
  return posts.map((post) => {
    if (post.heroImage && !post.heroImage.startsWith("/images/placeholders/")) return post;
    const heroImage = generatedBlogHeroImages[post.slug];
    return heroImage ? { ...post, heroImage } : applyBlogMediaSafety(post);
  });
}

export const getLiveBlogPosts = cache(async function getLiveBlogPosts(): Promise<BlogPost[]> {
  const rows = await contentRows("blog");
  if (!rows.length) return resolveBlogHeroImages(blogPosts);
  const managedSlugs = new Set(rows.map((row) => row.slug));
  const overrides = new Map(rows.filter((row) => row.status === "published").map((row) => {
    const fallback = blogPosts.find((post) => post.slug === row.slug);
    const body = objectBody(row);
    return [row.slug, { ...fallback, ...body, slug: row.slug, title: row.title, metaDescription: row.seo_description || row.excerpt || String(body.metaDescription || ""), publishedAt: row.published_at || row.publish_at || String(body.publishedAt || new Date().toISOString()), heroImage: fallback?.heroImage || row.featured_image || String(body.heroImage || "/images/placeholders/island-trip.svg"), relatedTourSlugs: Array.isArray(body.relatedTourSlugs) ? body.relatedTourSlugs as string[] : fallback?.relatedTourSlugs || [], intro: String(body.intro || row.excerpt || ""), sections: Array.isArray(body.sections) ? body.sections as BlogPost["sections"] : fallback?.sections || [], faqs: Array.isArray(body.faqs) ? body.faqs as BlogPost["faqs"] : fallback?.faqs || [] } as BlogPost];
  }));
  return resolveBlogHeroImages([...blogPosts.filter((post) => !managedSlugs.has(post.slug)), ...overrides.values()]);
});

function applyBlogMediaSafety(post: BlogPost): BlogPost {
  if (post.heroImage && !post.heroImage.startsWith("/images/placeholders/")) return post;
  const text = `${post.title} ${post.intro}`.toLowerCase();
  const heroImage = /diving|underwater|scuba/.test(text) ? "/images/placeholders/diving.svg"
    : /desert|safari|quad|camel/.test(text) ? "/images/placeholders/desert-experience.svg"
    : /transfer|airport/.test(text) ? "/images/placeholders/private-transfer.svg"
    : /luxor|cairo|temple|culture/.test(text) ? "/images/placeholders/cultural-trip.svg"
    : "/images/placeholders/island-trip.svg";
  return { ...post, heroImage };
}

export const getPublicSiteSettings = cache(async function getPublicSiteSettings(): Promise<Record<string, unknown>> {
  const client = createAdminClient();
  if (!client) return {};
  const { data, error } = await client.from("site_settings").select("key,value").eq("public", true);
  if (error) { console.error("Could not load public site settings", error.message); return {}; }
  return Object.fromEntries((data || []).map((row) => [row.key, row.value]));
});
