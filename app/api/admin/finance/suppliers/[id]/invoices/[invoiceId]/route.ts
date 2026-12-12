import { NextRequest } from "next/server";
import { financeAuthorization, financeDbError, financeJson, isUuid } from "@/lib/finance/api";
import { commissionInvoiceSchema } from "@/lib/finance/commission-invoice";
import { hasValidRequestOrigin } from "@/lib/request-origin";
import { createRequiredAdminClient } from "@/utils/supabase/admin";
import { loadMonthlyCommission } from "@/lib/finance/monthly-commission-data";
import { withTicketPrices } from "@/lib/finance/monthly-commission";

type Context={params:Promise<{id:string;invoiceId:string}>};
async function paused(context:Context,permission:"view_finance"|"manage_finance") {
  const {id,invoiceId}=await context.params;
  if(!isUuid(id)||!isUuid(invoiceId))return financeJson({error:"Invalid invoice."},400);
  const {user,allowed}=await financeAuthorization(permission);
  if(!user)return financeJson({error:"Sign in required."},401);
  if(!allowed)return financeJson({error:"Finance access required."},403);
  return financeJson({error:"Supplier invoice exports and delivery are paused pending the privacy-safe statements release."},410);
}
export async function GET(_request:NextRequest,context:Context){return paused(context,"view_finance");}
export async function POST(request:NextRequest,context:Context){
  if(!hasValidRequestOrigin(request))return financeJson({error:"Invalid origin."},403);
  return paused(context,"manage_finance");
}

/** Refresh an existing unsent draft; old previews remain viewable but cannot be sent unchecked. */
export async function PATCH(request: NextRequest, context: Context) {
  if (!hasValidRequestOrigin(request)) return financeJson({ error: "Invalid origin." }, 403);
  const { id, invoiceId } = await context.params;
  if (!isUuid(id) || !isUuid(invoiceId)) return financeJson({ error: "Invalid invoice." }, 400);
  const { supabase, user, allowed } = await financeAuthorization("manage_finance");
  if (!user) return financeJson({ error: "Sign in required." }, 401);
  if (!allowed) return financeJson({ error: "Finance management access required." }, 403);
  try {
    const result = await supabase.from("supplier_commission_invoices").select("*").eq("id", invoiceId).eq("supplier_id", id).maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) return financeJson({ error: "Invoice not found." }, 404);
    if (result.data.status !== "draft") return financeJson({ error: "Only unsent drafts can be refreshed." }, 409);
    const old = commissionInvoiceSchema.parse(result.data.document);
    const current = await loadMonthlyCommission(supabase, id, old.period, old.currency);
    let update = createRequiredAdminClient().from("supplier_commission_invoices").update({ document: { ...withTicketPrices(current, old), notes: old.source ? old.notes : "" } })
      .eq("id", invoiceId).eq("supplier_id", id).eq("status", "draft");
    update = old.source ? update.eq("document->source->>fingerprint", old.source.fingerprint).eq("document->source->>generatedAt", old.source.generatedAt)
      : update.is("document->source", null);
    const updated = await update.select().maybeSingle();
    if (updated.error) throw updated.error;
    if (!updated.data) return financeJson({ error: "The draft changed. Reload and try again." }, 409);
    return financeJson({ invoice: updated.data });
  } catch (error) { return financeDbError(error); }
}
