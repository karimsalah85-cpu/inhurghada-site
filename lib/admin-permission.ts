import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getActiveAdminProfile, type AdminPermission } from "@/lib/admin-auth";
import { createClient } from "@/utils/supabase/server";

export type LivePermission = AdminPermission | "view_bookings" | "edit_bookings" | "view_expenses" | "edit_expenses" | "view_suppliers" | "edit_suppliers" | "view_analytics" | "view_reports" | "manage_operations" | "manage_content" | "manage_settings" | "manage_users" | "view_finance" | "manage_finance";

export async function getAdminAuthorization(permission: LivePermission) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  return { supabase, user, allowed: await hasLivePermission(supabase, user, permission) };
}

/** Check membership first, even against a database whose legacy permission RPC is not migrated yet. */
export async function hasLivePermission(supabase: SupabaseClient, user: User | null, permission: LivePermission) {
  if (!(await getActiveAdminProfile(supabase, user))) return false;
  try {
    const { data, error } = await supabase.rpc("admin_has_permission", { permission_name: permission });
    if (error) {
      console.error("Admin permission lookup failed", { code: error.code });
      return false;
    }
    return data === true;
  } catch {
    console.error("Admin permission lookup unavailable");
    return false;
  }
}
