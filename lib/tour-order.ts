import type { Tour } from "@/data/tours";

/** Trips that lead the homepage and the "Featured" order on /tours. */
const featuredSlugs = ["orange-bay", "full-day-diving", "dolphin-house-marsa-alam", "marsa-mubarak-snorkeling", "basic-diver-jeddah", "jeddah-yacht-sunset-cruise"];

function rank(tour: Tour) {
  const index = featuredSlugs.indexOf(tour.slug);
  if (index !== -1) return index;
  // Trips with an earned badge come before ones that are only marked as new.
  return tour.badge && tour.badge !== "New" ? 100 : 200;
}

/** Stable: trips of equal rank keep their catalogue order. */
export function sortFeaturedTours<T extends Tour>(list: T[]): T[] {
  return [...list].sort((left, right) => rank(left) - rank(right));
}
