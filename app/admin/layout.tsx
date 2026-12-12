import type { Metadata } from "next";
import AdminShell from "@/components/admin/AdminShell";
import { getActiveAdminProfile, type AdminPermission } from "@/lib/admin-auth";
import { hasLivePermission } from "@/lib/admin-permission";
import { createClient } from "@/utils/supabase/server";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  const profile = await getActiveAdminProfile(supabase, user);
  if (!profile) return children;
  const allPermissions = ["marketplace_approve","marketplace_publish","marketplace_pricing","marketplace_ops","bookings", "content", "operations", "finance", "suppliers", "reports", "settings", "staff"] satisfies AdminPermission[];
  const permissionChecks = await Promise.all(allPermissions.map((permission) => hasLivePermission(supabase, user, permission)));
  const permissions = allPermissions.filter((_, index) => permissionChecks[index]);
  const role = profile.role;
  const deployment = (process.env.APP_ENV || process.env.VERCEL_ENV || process.env.NODE_ENV || "development").toLowerCase();
  const environment = deployment === "production" || deployment === "live" ? "live" : "test";
  return <AdminShell permissions={permissions} role={role} environment={environment}>{children}</AdminShell>;
}
