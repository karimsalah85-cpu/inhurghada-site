import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { siteUrl } from "@/lib/seo";

export const supplierCsrfCookie = "drs_supplier_csrf";
export const supplierShareCookie = "drs_supplier_share";
const pattern = /^ss1_[A-Za-z0-9_-]{43}$/;
export const supplierTokenLifetimeSeconds = 72 * 60 * 60;

/** Old deterministic HMAC links never match the new format. */
export function hashSupplierRequestToken(token: string | null | undefined) {
  return token && pattern.test(token) ? createHash("sha256").update(token).digest("hex") : null;
}
export function supplierRequestUrl(token: string) {
  if (!hashSupplierRequestToken(token)) throw new Error("Invalid share token");
  return new URL(`/supplier/${token}`,siteUrl).toString();
}
export async function issueSupplierRequestToken(database: SupabaseClient, requestId: string) {
  const token = `ss1_${randomBytes(32).toString("base64url")}`;
  const now = new Date();
  const { error } = await database.from("supplier_share_tokens").insert({ request_id: requestId,
    token_hash: hashSupplierRequestToken(token), created_at: now.toISOString(),
    expires_at: new Date(now.getTime()+supplierTokenLifetimeSeconds*1000).toISOString() });
  if (error) throw new Error("Supplier sharing unavailable");
  return supplierRequestUrl(token);
}
export async function revokeSupplierRequestTokens(database: SupabaseClient, requestId: string) {
  const { error } = await database.from("supplier_share_tokens").update({ revoked_at:new Date().toISOString() }).eq("request_id",requestId).is("revoked_at",null);
  if (error) throw new Error("Supplier sharing unavailable");
}
