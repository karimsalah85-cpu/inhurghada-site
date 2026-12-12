import type { SupabaseClient, User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { getActiveAdminProfile, isAdminOwner, isAuthorizedAdmin } from "@/lib/admin-auth";
import { getAdminAuthorization, hasLivePermission } from "@/lib/admin-permission";

const session = vi.hoisted(() => ({ user: null as User | null, client: null as SupabaseClient | null }));
vi.mock("@/utils/supabase/server", () => ({ createClient: async () => session.client }));

const user = { id: "10000000-0000-4000-8000-000000000001", email: "owner@example.test", app_metadata: { admin_role: "owner" }, user_metadata: { admin_role: "owner" } } as unknown as User;
const profile = { id: user.id, role: "owner", active: true };
let client: SupabaseClient;
let result: { data: unknown; error: unknown };
let rpc: ReturnType<typeof vi.fn>;
let eq: ReturnType<typeof vi.fn>;

beforeEach(() => {
  result = { data: profile, error: null };
  rpc = vi.fn().mockResolvedValue({ data: true, error: null });
  const chain = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), maybeSingle: vi.fn(async () => result) };
  eq = chain.eq;
  client = { from: vi.fn(() => chain), rpc, auth: { getUser: async () => ({ data: { user: session.user } }) } } as unknown as SupabaseClient;
  session.client = client;
  session.user = user;
});

describe("live admin membership", () => {
  it("denies email and metadata owner claims without a profile, even if the legacy RPC allows access", async () => {
    result.data = null;
    expect(await isAuthorizedAdmin(client, user)).toBe(false);
    expect(await isAdminOwner(client, user)).toBe(false);
    expect(await hasLivePermission(client, user, "settings")).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("accepts an active owner profile and queries by the authenticated user id", async () => {
    expect(await isAuthorizedAdmin(client, user)).toBe(true);
    expect(await isAdminOwner(client, user)).toBe(true);
    expect(await hasLivePermission(client, user, "settings")).toBe(true);
    expect(eq).toHaveBeenCalledWith("id", user.id);
    expect(eq).toHaveBeenCalledWith("active", true);
  });

  it.each([
    { ...profile, active: false },
    { ...profile, id: "20000000-0000-4000-8000-000000000002" },
    { ...profile, role: "supplier" },
  ])("rejects inactive, mismatched or unsupported profiles: %j", async (row) => {
    result.data = row;
    expect(await getActiveAdminProfile(client, user)).toBeNull();
    expect(await hasLivePermission(client, user, "bookings")).toBe(false);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("uses the database role instead of stale owner metadata", async () => {
    result.data = { ...profile, role: "sales" };
    expect(await isAuthorizedAdmin(client, user)).toBe(true);
    expect(await isAdminOwner(client, user)).toBe(false);
    rpc.mockResolvedValue({ data: false, error: null });
    expect(await hasLivePermission(client, user, "finance")).toBe(false);
  });

  it("fails closed on missing tables and profile lookup errors", async () => {
    result = { data: null, error: { code: "42P01" } };
    expect(await hasLivePermission(client, user, "settings")).toBe(false);
    vi.mocked(client.from).mockImplementation(() => { throw new Error("unavailable"); });
    expect(await isAdminOwner(client, user)).toBe(false);
  });

  it("fails closed on RPC errors, unexpected results and thrown failures, including for owners", async () => {
    for (const response of [{ data: true, error: { code: "PGRST202" } }, { data: "true", error: null }, { data: null, error: null }]) {
      rpc.mockResolvedValue(response);
      expect(await hasLivePermission(client, user, "settings")).toBe(false);
    }
    rpc.mockRejectedValue(new Error("unavailable"));
    expect(await hasLivePermission(client, user, "settings")).toBe(false);
  });

  it("denies signed-out users and does not query the database", async () => {
    session.user = null;
    expect((await getAdminAuthorization("settings")).allowed).toBe(false);
    expect(client.from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("checks the session user in the common route authorization helper", async () => {
    result.data = null;
    expect((await getAdminAuthorization("settings")).allowed).toBe(false);
    result.data = profile;
    expect((await getAdminAuthorization("settings")).allowed).toBe(true);
  });
});
