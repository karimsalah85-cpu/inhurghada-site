import { NextResponse } from "next/server";
import { financeAuthorization, financeJson, isUuid } from "@/lib/finance/api";
import { createRequiredAdminClient } from "@/utils/supabase/admin";
import { createGiftCardPdf } from "@/lib/gift-pdf";
import type { GiftVoucher } from "@/lib/gift-vouchers";

/** The printable gift card, for staff to send on WhatsApp. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!isUuid(id)) return financeJson({ error: "Invalid gift voucher." }, 400);
  const { user, allowed } = await financeAuthorization("view_finance");
  if (!user) return financeJson({ error: "Sign in required." }, 401);
  if (!allowed) return financeJson({ error: "Finance access required." }, 403);
  const { data } = await createRequiredAdminClient().from("gift_vouchers").select("*").eq("id", id).maybeSingle();
  const voucher = data as GiftVoucher | null;
  if (!voucher?.code || voucher.status !== "active") return financeJson({ error: "Only an active gift voucher has a gift card." }, 404);
  const pdf = await createGiftCardPdf(voucher);
  return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="gift-card-${voucher.code}.pdf"`, "Cache-Control": "private, no-store" } });
}
