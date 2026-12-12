import { NextRequest } from "next/server";
import { financeAuthorization, financeJson, isUuid } from "@/lib/finance/api";

/** Supplier financial exports are paused until the Phase 2 privacy contract is approved. */
export async function GET(_request: NextRequest, context: {params:Promise<{id:string}>}) {
  const {id}=await context.params;
  if(!isUuid(id)) return financeJson({error:"Invalid supplier."},400);
  const {user,allowed}=await financeAuthorization("view_finance");
  if(!user) return financeJson({error:"Sign in required."},401);
  if(!allowed) return financeJson({error:"Finance access required."},403);
  return financeJson({error:"Supplier financial exports are paused pending the privacy-safe statements release. Internal finance records remain available."},410);
}
