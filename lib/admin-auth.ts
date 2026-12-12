import type { SupabaseClient } from "@supabase/supabase-js";

type AuthUser = { id: string };

export const adminRoles = ["owner", "manager", "sales", "finance", "operations", "content_editor", "operator"] as const;
export type AdminRole = typeof adminRoles[number];
export type AdminProfile = { id: string; role: AdminRole; active: boolean };

/** Live database membership is the only authority. Email and JWT metadata grant nothing. */
export async function getActiveAdminProfile(supabase: SupabaseClient, user: AuthUser | null | undefined): Promise<AdminProfile | null> {
  if (!user?.id) return null;
  try {
    const { data, error } = await supabase.from("admin_profiles")
      .select("id,role,active").eq("id", user.id).eq("active", true).maybeSingle();
    if (error) {
      console.error("Admin profile lookup failed", { code: error.code });
      return null;
    }
    if (!data || data.id !== user.id || data.active !== true || !adminRoles.includes(data.role as AdminRole)) return null;
    return data as AdminProfile;
  } catch {
    console.error("Admin profile lookup unavailable");
    return null;
  }
}

export async function isAuthorizedAdmin(supabase: SupabaseClient, user: AuthUser | null | undefined) {
  return (await getActiveAdminProfile(supabase, user)) !== null;
}

export async function isAdminOwner(supabase: SupabaseClient, user: AuthUser | null | undefined) {
  return (await getActiveAdminProfile(supabase, user))?.role === "owner";
}

export type AdminPermission = "marketplace_approve" | "marketplace_publish" | "marketplace_pricing" | "marketplace_ops" | "bookings" | "content" | "operations" | "finance" | "suppliers" | "reports" | "settings" | "staff";
export const rolePermissions: Record<AdminRole, AdminPermission[]> = {
  owner: ["marketplace_approve","marketplace_publish","marketplace_pricing","marketplace_ops","bookings","content","operations","finance","suppliers","reports","settings","staff"],
  manager: ["marketplace_approve","marketplace_publish","marketplace_ops","bookings","content","operations","suppliers","reports","settings"],
  sales: ["bookings","reports"],
  operations: ["marketplace_ops","bookings","operations","suppliers"],
  operator: ["bookings","operations"],
  content_editor: ["content"],
  finance: ["marketplace_pricing","finance","suppliers","reports"],
};
/** Display names: the "finance" role is the accountant. */
export const adminRoleLabels: Record<AdminRole, string> = {
  owner: "Owner", manager: "Manager", sales: "Sales", finance: "Accountant", operations: "Operations", content_editor: "Content editor", operator: "Operator",
};
export function permissionsForAdminRole(role: AdminRole) { return [...rolePermissions[role]]; }
