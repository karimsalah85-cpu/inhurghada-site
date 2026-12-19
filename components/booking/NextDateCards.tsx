"use client";

import { useEffect, useState } from "react";
import type { Language } from "@/components/settings/SiteSettingsContext";

type NextDateCardsProps = {
  dates: string[];
  value: string;
  tourSlug: string;
  language: Language;
  onSelect: (date: string) => void;
};

const LABELS: Record<Language, { heading: string; soldOut: string }> = {
  en: { heading: "Next available", soldOut: "Sold out" },
  ar: { heading: "أقرب المواعيد المتاحة", soldOut: "مكتمل" },
  de: { heading: "Nächste freie Termine", soldOut: "Ausgebucht" },
  ru: { heading: "Ближайшие даты", soldOut: "Мест нет" },
  pl: { heading: "Najbliższe terminy", soldOut: "Brak miejsc" },
  zh: { heading: "最近可订日期", soldOut: "已售罄" },
  it: { heading: "Prossime date disponibili", soldOut: "Esaurito" },
};

// Gregorian calendar everywhere: "ar-SA" would switch Arabic dates to the Hijri calendar.
export const calendarLocale = (language: string) => (language === "zh" ? "zh-CN" : language === "ar" ? "ar-EG" : language);

export default function NextDateCards({ dates, value, tourSlug, language, onSelect }: NextDateCardsProps) {
  const labels = LABELS[language] ?? LABELS.en;
  const locale = calendarLocale(language);
  const [soldOut, setSoldOut] = useState<Record<string, boolean>>({});
  const datesKey = dates.join(",");

  useEffect(() => {
    const controller = new AbortController();
    Promise.all(datesKey.split(",").map((date) =>
      fetch(`/api/availability?tour=${encodeURIComponent(tourSlug)}&date=${encodeURIComponent(date)}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : null))
        .then((result) => [date, Boolean(result?.managed && result?.soldOut)] as const)
        .catch(() => [date, false] as const),
    )).then((entries) => { if (!controller.signal.aborted) setSoldOut(Object.fromEntries(entries)); });
    return () => controller.abort();
  }, [datesKey, tourSlug]);

  const format = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { ...options, timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

  return (
    <div role="group" aria-label={labels.heading}>
      <p className="text-sm font-bold text-ink">{labels.heading}</p>
      <div className="mt-2 grid grid-cols-3 gap-2">
        {dates.map((date) => {
          const selected = date === value;
          const full = soldOut[date];
          return (
            <button
              key={date}
              type="button"
              disabled={full}
              aria-pressed={selected}
              aria-label={`${format(date, { weekday: "long", day: "numeric", month: "long" })}${full ? `, ${labels.soldOut}` : ""}`}
              onClick={() => onSelect(date)}
              className={`flex flex-col items-center rounded-2xl border px-2 py-3 transition focus:outline-none focus:ring-4 focus:ring-ocean-tint ${selected ? "border-ocean-dark bg-ocean-dark text-white shadow-md" : full ? "cursor-not-allowed border-line bg-surface-muted text-muted" : "border-line bg-white text-ink hover:border-ocean hover:bg-ocean-tint"}`}
            >
              <span className={`text-xs font-semibold ${selected ? "text-white/80" : "text-muted"}`}>{format(date, { weekday: "short" })}</span>
              <span className={`text-2xl font-black leading-tight tabular-nums ${full ? "line-through" : ""}`}>{format(date, { day: "numeric" })}</span>
              <span className={`text-xs font-semibold ${selected ? "text-white/80" : "text-muted"}`}>{full ? labels.soldOut : format(date, { month: "short" })}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
