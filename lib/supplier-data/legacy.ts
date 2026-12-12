import "server-only";
import { cookies } from "next/headers";
import { createAdminClient } from "@/utils/supabase/admin";
import { marketplaceEnabled } from "@/lib/marketplace";
import { hashSupplierRequestToken, supplierShareCookie } from "@/lib/supplier-request-token";
import { readSupplierBookingView, type SupplierBookingView } from "@/lib/supplier-booking-view";

export type SupplierShare = { id:string; status:string; updated_at:string; details:SupplierBookingView };
/** Temporary legacy token boundary; PR 3 replaces this with supplier session authorization. */
export async function loadSupplierShare(token?: string): Promise<SupplierShare | null> {
  if (!(await marketplaceEnabled())) return null;
  const value = token ?? (await cookies()).get(supplierShareCookie)?.value;
  const hash = hashSupplierRequestToken(value);
  if (!hash) return null;
  const database = createAdminClient();
  if (!database) return null;
  try {
    const { data,error } = await database.rpc("read_supplier_share",{p_token_hash:hash});
    if (error || !data) return null;
    return { id:data.id,status:data.status,updated_at:data.updated_at,details:readSupplierBookingView(data.details) };
  } catch { return null; }
}
