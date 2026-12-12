import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/utils/supabase/admin";

/** Missing setting, missing migration, DB failure: always OFF. */
export async function marketplaceEnabled(client?: SupabaseClient): Promise<boolean> {
  try {
    const database = client ?? createAdminClient();
    if (!database) return false;
    const { data, error } = await database.from("site_settings").select("value").eq("key","marketplace_enabled").maybeSingle();
    if(error || data?.value!==true) return false;
    const ready=await database.rpc("marketplace_runtime_ready");
    return !ready.error && ready.data===true;
  } catch { return false; }
}
