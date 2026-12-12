import { normalizeTripId } from "@/lib/trip-id";
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { isAuthorizedAdmin, type AdminPermission } from "@/lib/admin-auth";
import { hasLivePermission } from "@/lib/admin-permission";
import { hasValidRequestOrigin } from "@/lib/request-origin";
import { revalidatePath } from "next/cache";
import { movesReservedPlaces, validateAvailabilityRecord } from "@/lib/availability-record";
import { availabilityTourOptions, knownTourSlugs } from "@/lib/availability-tours";
import { DATE_PRICE_UNSUPPORTED } from "@/lib/date-pricing";

const tables = { content: "content_items", media: "media_assets", availability: "tour_availability", staff: "staff_members", assignments: "booking_assignments", notes: "customer_notes", templates: "communication_templates", queue: "communication_queue", settings: "site_settings", redirects: "redirect_rules" } as const;
const permissions: Record<keyof typeof tables, AdminPermission> = { content:"content",media:"content",availability:"operations",staff:"operations",assignments:"operations",notes:"operations",templates:"operations",queue:"operations",settings:"settings",redirects:"content" };
const previewMutationBlocked = () => process.env.VERCEL_ENV === "preview";

export async function PATCH(request: NextRequest, context: { params: Promise<{ resource: string; id: string }> }) {
  if (!hasValidRequestOrigin(request)) return NextResponse.json({ error: "Invalid origin." }, { status: 403 });
  if (previewMutationBlocked()) return NextResponse.json({ error: "Administration changes are disabled in this preview until an isolated test database is configured." }, { status: 503 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!(await isAuthorizedAdmin(supabase, user))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { resource, id } = await context.params;
  if (!Object.hasOwn(tables, resource)) return NextResponse.json({ error: "Unknown resource." }, { status: 400 });
  if (resource === "settings" && id === "marketplace_enabled") return NextResponse.json({error:"Marketplace rollout requires an approved owner migration."},{status:403});
  if (resource === "settings" && id === "currency_rates") return NextResponse.json({ error: "Currency rates are managed automatically." }, { status: 404 });
  if (!(await hasLivePermission(supabase, user, permissions[resource as keyof typeof tables]))) return NextResponse.json({error:"Your role cannot manage this resource."},{status:403});
  const table = tables[resource as keyof typeof tables];
  const key = resource === "settings" ? "key" : "id";
  const { data: before, error: readError } = await supabase.from(table).select("*").eq(key, id).single();
  if (readError) return NextResponse.json({ error: "Record not found." }, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  const allowed: Record<string, string[]> = {
    content: ["trip_id", "content_type", "slug", "locale", "status", "listing_status", "title", "excerpt", "body", "seo_title", "seo_description", "canonical_path", "featured_image", "publish_at"],
    media: ["storage_path", "public_url", "file_name", "mime_type", "alt_text", "credit", "source_url", "creator", "license_type", "license_url", "attribution_text", "attribution_required", "rights_status", "authenticity", "focal_x", "focal_y"], availability: ["tour_slug", "service_date", "start_time", "capacity", "blocked", "price_override", "currency", "notes"], staff: ["name", "staff_type", "phone", "languages", "active", "notes"], assignments: ["booking_id", "supplier_id", "staff_member_id", "assignment_type", "pickup_time", "internal_cost", "currency", "status", "notes"], notes: ["customer_key", "customer_name", "note", "tags"], templates: ["name", "channel", "event_key", "locale", "subject", "body", "active"], queue: ["booking_id", "template_id", "channel", "recipient", "scheduled_for", "status"], settings: ["value", "category", "public", "description"], redirects: ["source_path", "destination_path", "permanent", "active"],
  };
  const update = Object.fromEntries(allowed[resource].filter((field) => Object.hasOwn(body, field)).map((field) => [field, body[field]]));
  if (resource === "availability") {
    // Clearing a field sends "", which the database rejects for numbers and times; normalise first.
    const parsed = validateAvailabilityRecord(update, { partial: true, knownSlugs: Object.hasOwn(update, "tour_slug") && update.tour_slug !== before.tour_slug ? await knownTourSlugs(supabase) : undefined });
    if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
    for (const field of Object.keys(update)) delete update[field];
    Object.assign(update, parsed.value);
    // `reserved` belongs to this tour, date and time. Moving the record would carry those
    // places to a date the guests are not on, and leave their real date uncounted.
    // Guests are charged the date price in the trip's own currency.
    const priced = (await availabilityTourOptions(supabase)).find((option) => option.slug === (parsed.value.tour_slug ?? before.tour_slug));
    if ((parsed.value.price_override ?? null) != null && priced && !priced.datePrice) return NextResponse.json({ error: DATE_PRICE_UNSUPPORTED }, { status: 400 });
    if (priced) update.currency = priced.currency;
    if (Number(before.reserved || 0) > 0 && movesReservedPlaces(before, parsed.value)) {
      return NextResponse.json({ error: `${before.reserved} place(s) are already booked on this record, so its tour, date and start time are fixed. Add a new record for the other date instead.` }, { status: 409 });
    }
  }
  if (resource === "content" && Object.hasOwn(update, "trip_id")) {
    try { update.trip_id = normalizeTripId(update.trip_id); }
    catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 400 }); }
    if (update.trip_id && ((update.content_type ?? before.content_type) !== "tour" || (update.locale ?? before.locale) !== "en")) return NextResponse.json({ error: "Set the Trip ID on the English trip; it is shared across languages." }, { status: 400 });
  }
  if (resource === "content" && !["active", "paused", "unlisted"].includes(String(update.listing_status || before.listing_status || ""))) update.listing_status = "active";
  if (resource === "content" && typeof update.body === "string") { try { update.body = JSON.parse(update.body); } catch { update.body = { content: update.body }; } }
  if (resource === "staff" && typeof update.languages === "string") update.languages = update.languages.split(",").map((item: string) => item.trim()).filter(Boolean);
  if (resource === "notes" && typeof update.tags === "string") update.tags = update.tags.split(",").map((item: string) => item.trim()).filter(Boolean);
  if (["content", "availability", "templates", "redirects"].includes(resource)) update.updated_at = new Date().toISOString();
  if (resource === "content") update.updated_by = user!.id;
  if (resource === "media") {
    if (Object.hasOwn(update, "focal_x")) update.focal_x = Number(update.focal_x);
    if (Object.hasOwn(update, "focal_y")) update.focal_y = Number(update.focal_y);
    if (Object.hasOwn(update, "attribution_required")) update.attribution_required = Boolean(update.attribution_required);
    const { data, error } = await supabase.rpc("update_media_asset_atomic", {
      p_asset_id: id,
      p_updates: update,
      p_localizations: Object.hasOwn(body, "localizations") ? body.localizations : null,
      p_usages: Object.hasOwn(body, "usages") ? body.usages : null,
    }).single();
    if (error) return NextResponse.json({ error: error.message }, { status: 400 });
    await supabase.rpc("record_admin_audit", { action_name: "update", resource_name: resource, resource_identifier: id, summary_text: `Updated ${resource} record`, before_value: before, after_value: data });
    return NextResponse.json({ record: data }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const { data, error } = await supabase.from(table).update(update).eq(key, id).select().single();
  if (error) return NextResponse.json({ error: error.code === "23505" ? (resource === "availability" ? "This tour already has a record for that date and start time. Edit that record instead." : "This Trip ID or URL slug is already in use.") : error.message }, { status: 400 });
  await supabase.rpc("record_admin_audit", { action_name: "update", resource_name: resource, resource_identifier: id, summary_text: `Updated ${resource} record`, before_value: before, after_value: data });
  if (resource === "content") {
    revalidatePath("/", "layout");
    revalidatePath("/sitemap.xml");
  }
  return NextResponse.json({ record: data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ resource: string; id: string }> }) {
  if (!hasValidRequestOrigin(request)) return NextResponse.json({ error: "Invalid origin." }, { status: 403 });
  if (previewMutationBlocked()) return NextResponse.json({ error: "Administration changes are disabled in this preview until an isolated test database is configured." }, { status: 503 });
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!(await isAuthorizedAdmin(supabase, user))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { resource, id } = await context.params;
  if (!Object.hasOwn(tables, resource)) return NextResponse.json({ error: "Unknown resource." }, { status: 400 });
  if (resource === "settings" && id === "marketplace_enabled") return NextResponse.json({error:"Marketplace rollout requires an approved owner migration."},{status:403});
  if (resource === "settings" && id === "currency_rates") return NextResponse.json({ error: "Currency rates are managed automatically." }, { status: 404 });
  if (!(await hasLivePermission(supabase, user, permissions[resource as keyof typeof tables]))) return NextResponse.json({error:"Your role cannot manage this resource."},{status:403});
  const table = tables[resource as keyof typeof tables];
  const key = resource === "settings" ? "key" : "id";
  const { data: before, error: readError } = await supabase.from(table).select("*").eq(key, id).single();
  if (readError) return NextResponse.json({ error: "Record not found." }, { status: 404 });
  if (resource === "media") {
    const mediaUrl = String(before.public_url || before.storage_path || "");
    const { data: explicitUsages, error: usageError } = await supabase.from("media_usages").select("owner_type,owner_key,role").eq("asset_id", id).limit(20);
    if (usageError) return NextResponse.json({ error: "Image usage could not be verified, so deletion was blocked." }, { status: 503 });
    const { data: contentRows, error: contentError } = await supabase.from("content_items").select("id,title,featured_image,body").limit(1000);
    if (contentError) return NextResponse.json({ error: "Legacy image usage could not be verified, so deletion was blocked." }, { status: 503 });
    const legacyUsages = (contentRows || []).filter((row) => row.featured_image === mediaUrl || JSON.stringify(row.body || {}).includes(mediaUrl)).map((row) => ({ owner_type: "content", owner_key: String(row.id), role: String(row.title || "content") }));
    const usages = [...(explicitUsages || []), ...legacyUsages];
    if (usages.length) return NextResponse.json({ error: "This image is still in use and cannot be deleted.", usages }, { status: 409 });
  }
  // Assignments carry partner costs, so "removing" one cancels it; the finance
  // sync then drops its cost and reverses what the partner was owed.
  if (resource === "assignments") {
    const { error: cancelError } = await supabase.from(table).update({ status: "cancelled", updated_at: new Date().toISOString() }).eq(key, id);
    if (cancelError) return NextResponse.json({ error: cancelError.message }, { status: 400 });
    await supabase.rpc("record_admin_audit", { action_name: "update", resource_name: resource, resource_identifier: id, summary_text: "Cancelled assignment", before_value: before });
    return NextResponse.json({ deleted: false, cancelled: true }, { headers: { "Cache-Control": "private, no-store" } });
  }
  const { error } = await supabase.from(table).delete().eq(key, id);
  // Multi-trip bookings hold their places against the record itself, so it cannot be removed under them.
  if (error && resource === "availability" && error.code === "23503") return NextResponse.json({ error: "Multi-trip bookings hold places on this date, so the record cannot be deleted. Clear its seat limit or reopen it instead." }, { status: 409 });
  if (error) return NextResponse.json({ error: error.code === "23505" ? "This Trip ID or URL slug is already in use." : error.message }, { status: 400 });
  await supabase.rpc("record_admin_audit", { action_name: "delete", resource_name: resource, resource_identifier: id, summary_text: `Deleted ${resource} record`, before_value: before });
  return NextResponse.json({ deleted: true }, { headers: { "Cache-Control": "private, no-store" } });
}
