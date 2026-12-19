import { describe, expect, it } from "vitest";
import { tours } from "@/data/tours";
import { freeCancellationHours } from "@/lib/tour-booking";
import { tourIndexMarkdown, tourPrice, tourToMarkdown } from "@/lib/tour-markdown";

describe("tour markdown for agents", () => {
  const tour = tours.find((item) => item.slug === "full-day-snorkeling")!;

  it("includes price, cancellation and the bookable page link", () => {
    const md = tourToMarkdown(tour, "https://dailyredsea.com/tours/full-day-snorkeling");
    expect(md).toMatch(/^# /);
    expect(md).toContain(tourPrice(tour));
    expect(md).toContain("free up to 48 hours before");
    expect(md).toContain("https://dailyredsea.com/tours/full-day-snorkeling");
    expect(md).not.toMatch(/\n\n\n/);
  });

  it("uses the tour's own cancellation window", () => {
    expect(freeCancellationHours("horse-riding-el-gouna")).toBe(24);
    expect(freeCancellationHours("full-day-snorkeling")).toBe(48);
  });

  it("lists only bookable tours in the index", () => {
    const md = tourIndexMarkdown(tours, "https://dailyredsea.com");
    expect(md).toContain("/tours/full-day-snorkeling.md");
    for (const hidden of tours.filter((item) => item.listingStatus === "unlisted" || item.listingStatus === "paused")) {
      expect(md).not.toContain(`/tours/${hidden.slug}.md`);
    }
  });
});
