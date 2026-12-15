"use client";

import { usePathname } from "next/navigation";

/**
 * When Vercel regenerates the cached homepage in the background, the path seen during
 * rendering can be "/index" (or empty) instead of "/". Normalizing it keeps the cached
 * HTML identical to what the browser renders, avoiding a hydration mismatch.
 */
export function normalizePublicPathname(pathname: string | null) {
  return !pathname || pathname === "/index" ? "/" : pathname;
}

export function usePublicPathname() {
  return normalizePublicPathname(usePathname());
}
