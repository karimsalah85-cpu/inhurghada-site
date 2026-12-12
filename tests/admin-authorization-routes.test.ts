import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  profile: null as { id: string; role: string; active: boolean } | null,
  error: null as { code: string } | null,
  privilegedClient: vi.fn(),
  signOut: vi.fn(),
}));
const id = "10000000-0000-4000-8000-000000000001";
vi.mock("@/lib/request-origin", () => ({ hasValidRequestOrigin: () => true }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitShared: async () => ({ allowed: true }) }));
vi.mock("@/utils/supabase/admin", () => ({ createRequiredAdminClient: mocks.privilegedClient }));
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => {
  const user = { id: "10000000-0000-4000-8000-000000000001", email: "claimed-owner@example.test", app_metadata: { admin_role: "owner" }, user_metadata: { admin_role: "owner" } };
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: mocks.profile, error: mocks.error }) };
  return { from: () => chain, auth: {
    getUser: async () => ({ data: { user } }),
    signInWithPassword: async () => ({ data: { user }, error: null }),
    signOut: mocks.signOut,
    mfa: { getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: "aal1", nextLevel: "aal1" } }) },
  } };
} }));

import { POST as login } from "@/app/api/admin/login/route";
import { POST as createStaff, PATCH as updateStaff } from "@/app/api/admin/staff-accounts/route";
import { GET as rolePermissions } from "@/app/api/admin/role-permissions/route";

beforeEach(() => { vi.clearAllMocks(); mocks.profile = null; mocks.error = null; });
const request = (path: string) => new NextRequest(`https://example.test${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "claimed-owner@example.test", password: "synthetic-test-password" }) });

describe("admin route profile boundary", () => {
  it.each([null, { id, role: "owner", active: false }])("rejects login and owner-only routes without active membership: %j", async (profile) => {
    mocks.profile = profile;
    expect((await login(request("/api/admin/login"))).status).toBe(403);
    expect(mocks.signOut).toHaveBeenCalled();
    expect((await createStaff(request("/api/admin/staff-accounts"))).status).toBe(403);
    expect((await rolePermissions()).status).toBe(403);
    expect(mocks.privilegedClient).not.toHaveBeenCalled();
  });

  it("fails closed when the profile table is missing", async () => {
    mocks.error = { code: "42P01" };
    expect((await createStaff(request("/api/admin/staff-accounts"))).status).toBe(403);
    expect(mocks.privilegedClient).not.toHaveBeenCalled();
  });

  it("allows active owner login while ignoring conflicting JWT metadata", async () => {
    mocks.profile = { id, role: "owner", active: true };
    expect((await login(request("/api/admin/login"))).status).toBe(200);
    expect(mocks.signOut).not.toHaveBeenCalled();
  });

  it("rejects disabling or demoting an owner before any write", async () => {
    mocks.profile = { id, role: "owner", active: true };
    const update = vi.fn();
    const chain = { select: () => chain, eq: () => chain, single: async () => ({ data: { email: "owner@example.test", role: "owner", active: true }, error: null }), update };
    mocks.privilegedClient.mockReturnValue({ from: () => chain });
    expect((await updateStaff(new NextRequest("https://example.test/api/admin/staff-accounts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, role: "sales", active: false }) }))).status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it("does not grant owner-only actions to a sales profile with stale owner metadata", async () => {
    mocks.profile = { id, role: "sales", active: true };
    expect((await createStaff(request("/api/admin/staff-accounts"))).status).toBe(403);
    expect((await rolePermissions()).status).toBe(403);
    expect(mocks.privilegedClient).not.toHaveBeenCalled();
  });
});
