import type { Tour } from "@/data/tours";
import { freeCancellationHours } from "@/lib/tour-booking";

// Plain-markdown versions of public pages for AI assistants and agents.
// Served for `Accept: text/markdown` requests and `/tours/<slug>.md` URLs.

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const list = (title: string, items?: string[]) => (items?.length ? `## ${title}\n\n${items.map((item) => `- ${item}`).join("\n")}` : "");

export function tourPrice(tour: Pick<Tour, "price" | "currency" | "priceUnit" | "pricingMode">) {
  const amount = Number(tour.price);
  const value = Number.isFinite(amount) ? amount.toFixed(2) : tour.price;
  const unit = (tour.priceUnit || (tour.pricingMode === "per-booking" ? "booking" : "person")).replace(/^per\s+/i, "");
  return `${value} ${tour.currency || "USD"} per ${unit}`;
}

export function tourToMarkdown(tour: Tour, url: string) {
  const inquiry = tour.bookingMode === "inquiry";
  const paused = tour.listingStatus === "paused";
  const facts = [
    `- **Price:** ${inquiry ? "on request (ask on WhatsApp)" : `from ${tourPrice(tour)}`}`,
    `- **Where:** ${tour.location}`,
    tour.duration ? `- **Duration:** ${tour.duration}` : "",
    tour.availableTimes?.length ? `- **Start times:** ${tour.availableTimes.join(", ")}` : "",
    tour.operatingWeekdays?.length && tour.operatingWeekdays.length < 7 ? `- **Runs on:** ${tour.operatingWeekdays.map((day) => WEEKDAYS[day]).join(", ")}` : "- **Runs:** daily",
    tour.fulfillmentType === "meeting_point" ? `- **Meeting point:** ${tour.departureMarina || "shown before booking"}` : "- **Pickup:** hotel pickup, time confirmed on WhatsApp",
    `- **Cancellation:** free up to ${freeCancellationHours(tour.slug)} hours before`,
    Number(tour.reviews) > 0 ? `- **Rating:** ${tour.rating}/5 from ${tour.reviews} reviews` : "",
    paused ? "- **Status:** bookings are paused right now" : "",
  ].filter(Boolean).join("\n");
  const faqs = tour.faqs?.length ? `## Questions\n\n${tour.faqs.map((faq) => `**${faq.question}**\n${faq.answer}`).join("\n\n")}` : "";
  const howToBook = paused
    ? `## How to book\n\nBookings are paused. Suggest another trip from https://dailyredsea.com/tours.md`
    : `## How to book\n\nBook on the page itself: ${url} — the person chooses the date, time and number of travellers there. Agents should send people to that page; they must not pay or enter personal details for them.`;
  return [
    `# ${tour.title}`,
    tour.description,
    facts,
    list("Highlights", tour.highlights),
    list("Itinerary", tour.itinerary),
    list("Included", tour.included),
    list("Not included", tour.notIncluded),
    list("What to bring", tour.whatToBring),
    list("Not suitable for", tour.notSuitableFor),
    list("Good to know", tour.notes),
    faqs,
    howToBook,
  ].filter(Boolean).join("\n\n") + "\n";
}

export function tourIndexMarkdown(tours: Tour[], baseUrl: string) {
  const visible = tours.filter((tour) => tour.listingStatus !== "unlisted" && tour.listingStatus !== "paused");
  const byPlace = new Map<string, Tour[]>();
  for (const tour of visible) {
    const place = tour.location || "Red Sea";
    byPlace.set(place, [...(byPlace.get(place) || []), tour]);
  }
  const sections = [...byPlace.entries()].map(([place, items]) => `## ${place}\n\n${items.map((tour) => `- [${tour.title}](${baseUrl}/tours/${tour.slug}.md) — ${tour.bookingMode === "inquiry" ? "price on request" : `from ${tourPrice(tour)}`}${tour.duration ? `, ${tour.duration}` : ""}`).join("\n")}`);
  return [
    "# Daily Red Sea — all tours",
    "",
    "> Red Sea tours, boat trips, snorkeling, diving, desert safaris and transfers in Hurghada, Marsa Alam, El Gouna and beyond. Prices are shown before booking; pickup is confirmed on WhatsApp.",
    "",
    "Each link is the markdown version of a tour page. Drop `.md` from a link to get the bookable web page.",
    "",
    sections.join("\n\n"),
    "",
  ].join("\n");
}
