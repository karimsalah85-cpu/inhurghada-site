import { opaqueToken, validToken, csrfCookie } from "@/lib/marketplace-security";
import { loadSupplierShare } from "@/lib/supplier-data/legacy";
import { supplierShareCookie } from "@/lib/supplier-request-token";
import { marketplaceEnabled } from "@/lib/marketplace";
import { NextResponse, type NextFetchEvent, type NextRequest } from "next/server";
import { updateSession } from "@/utils/supabase/proxy";
import { canonicalAliasTarget, isKnownApplicationPath, isStaticAssetPath } from "@/lib/public-routes";
import { recordServerHit } from "@/lib/server-hit-counter";
import { lookupRedirectRule } from "@/lib/redirect-rules";
import { isPublishedContentPath } from "@/lib/known-content";

// A raw, consent-independent page-view counter. Counts one hit per real
// public document navigation (not prefetches, assets, API calls, or the admin
// area) so /admin/analytics can compare it against the GA4 numbers.
function isCountableNavigation(request: NextRequest, pathname: string) {
  if (request.method !== "GET") return false;
  if (pathname.startsWith("/api") || pathname.startsWith("/admin") || pathname.startsWith("/_next")) return false;
  if (pathname.includes(".")) return false; // robots.txt, sitemap.xml, icons, etc.
  const headers = request.headers;
  if (headers.get("next-router-prefetch") || headers.get("x-middleware-prefetch")) return false;
  if (headers.get("purpose") === "prefetch" || (headers.get("sec-purpose") || "").includes("prefetch")) return false;
  const wantsHtml = headers.get("sec-fetch-dest") === "document" || (headers.get("accept") || "").includes("text/html");
  return wantsHtml;
}

export async function proxy(request: NextRequest, event: NextFetchEvent) {
  const pathname = request.nextUrl.pathname;
  // Stop before redirects, hit counting, analytics or supplier code can run.
  if(pathname==="/supplier" || pathname.startsWith("/supplier/") || pathname.startsWith("/api/supplier-requests/") || pathname.startsWith("/api/supplier/")) {
    if(!(await marketplaceEnabled())) return notFoundResponse();
    if(process.env.VERCEL_ENV==="preview" && pathname.startsWith("/api/supplier/") && !["GET","HEAD","OPTIONS"].includes(request.method)) return NextResponse.json({error:"Supplier changes are disabled in previews without an isolated database."},{status:503,headers:{"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex"}});
    if(pathname==="/supplier/request") {
      const token=request.cookies.get(supplierShareCookie)?.value;
      if(!token || !(await loadSupplierShare(token))) return notFoundResponse();
    }
    const csrf=request.cookies.get(csrfCookie)?.value;
    const newCsrf=validToken(csrf)?null:opaqueToken();
    if(newCsrf) request.cookies.set(csrfCookie,newCsrf);
    const response=await updateSession(request);
    if(newCsrf) response.cookies.set(csrfCookie,newCsrf,{httpOnly:true,secure:true,sameSite:"lax",path:"/",maxAge:86400});
    response.headers.set("Referrer-Policy","no-referrer");
    response.headers.set("X-Robots-Tag","noindex");
    response.headers.set("Cache-Control","private, no-store");
    return response;
  }
  // Real static assets and framework metadata routes: serve as-is, skipping the
  // redirect lookup, auth-cookie refresh and soft-404 guard below.
  if (isStaticAssetPath(pathname)) return NextResponse.next();
  const previewAuthRoutes = new Set(["/api/admin/login", "/api/admin/logout", "/api/admin/forgot-password"]);
  if (process.env.VERCEL_ENV === "preview" && pathname.startsWith("/api/admin/") && !previewAuthRoutes.has(pathname) && !["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    return NextResponse.json({ error: "Administration changes are disabled in this preview until an isolated test database is configured." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
  const aliasTarget = canonicalAliasTarget(pathname);
  if (aliasTarget) return NextResponse.redirect(new URL(aliasTarget, request.url), 301);
  if (!isKnownApplicationPath(pathname)) return notFoundResponse();
  if (isCountableNavigation(request, pathname)) event.waitUntil(recordServerHit());

  if (!pathname.startsWith("/api/") && !pathname.startsWith("/admin")) {
    const rule = await lookupRedirectRule(pathname);
    if (rule) return NextResponse.redirect(new URL(rule.destination_path, request.url), rule.permanent ? 308 : 307);
    // A missing trip or article must answer 404 here: once the page streams it can only send 200.
    if (!(await isPublishedContentPath(pathname))) return notFoundResponse();
  }
  return updateSession(request);
}

function notFoundResponse() {
  return new NextResponse(
    "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Page not found | Daily Red Sea</title></head><body><main><h1>Page not found</h1><p>The requested Daily Red Sea page does not exist.</p><p><a href=\"/\">Return to the homepage</a></p></main></body></html>",
    { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer", "Cache-Control": "private, no-store" } },
  );
}

export const config = {
  // Run for everything except Next's build output. Requests that carry a file
  // extension now reach the proxy too, so `isStaticAssetPath` can pass the real
  // /public assets straight through while unknown `/whatever.ext` paths get a
  // clean 404 instead of a 200 HTML shell (soft 404).
  matcher: ["/((?!_next/static|_next/image).*)"],
};
