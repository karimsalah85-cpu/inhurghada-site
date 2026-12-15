"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useState } from "react";

const PAGE_SIZE = 30;

/**
 * Searchable directory of every guide. All links are in the server-rendered HTML so
 * search engines can follow them; the ones past the first page are only visually hidden.
 */
export default function BlogDirectory({ posts, copy }: { posts: { href: string; title: string }[]; copy: { heading: string; search: string; more: string; empty: string } }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = words.length ? posts.filter((post) => words.every((word) => post.title.toLowerCase().includes(word))) : posts;
  return (
    <section aria-labelledby="all-guides-title" className="mt-16">
      <h2 id="all-guides-title" className="text-2xl font-black sm:text-3xl">{copy.heading} <span className="text-base font-semibold text-muted" aria-live="polite">({matches.length})</span></h2>
      <label className="mt-5 flex max-w-xl items-center gap-3 rounded-2xl border border-line bg-white px-4 shadow-sm focus-within:border-ocean">
        <Search size={18} className="shrink-0 text-ocean-dark" aria-hidden="true" />
        <span className="sr-only">{copy.search}</span>
        <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setLimit(PAGE_SIZE); }} placeholder={copy.search} className="min-h-12 w-full min-w-0 bg-transparent outline-none" />
      </label>
      <ul className="mt-5 grid gap-x-8 sm:grid-cols-2">
        {matches.map((post, index) => (
          <li key={post.href} className={index < limit ? "border-b border-line" : "hidden"}>
            <Link href={post.href} prefetch={false} className="flex min-h-12 items-center py-2 font-semibold leading-6 text-ink transition hover:text-ocean-dark">{post.title}</Link>
          </li>
        ))}
      </ul>
      {!matches.length ? <p className="mt-6 text-muted">{copy.empty}</p> : null}
      {matches.length > limit ? <button type="button" onClick={() => setLimit((current) => current + PAGE_SIZE)} className="mt-6 min-h-12 rounded-full border border-ocean-dark px-6 font-bold text-ocean-dark transition hover:bg-ocean-tint">{copy.more}</button> : null}
    </section>
  );
}
