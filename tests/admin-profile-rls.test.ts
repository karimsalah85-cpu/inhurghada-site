import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { actAs, createFinanceDatabase, createStaff, owner, system, type FinanceDb } from "./support/finance-db";

let db: FinanceDb;
let manager: { uid: string; email: string };
beforeAll(async () => {
  db = await createFinanceDatabase();
  manager = await createStaff(db, "manager");
  // Simulate hosted projects retaining Supabase's older authenticated grants,
  // then apply the actual hotfix on top of the full historical schema.
  await db.exec("grant usage on schema public, auth to authenticated; grant all on public.admin_profiles to authenticated");
  await db.exec(readFileSync(new URL("../supabase/migrations/20261212115655_admin_profile_authorization.sql", import.meta.url), "utf8"));
}, 120_000);
afterAll(async () => { await db?.close(); });

describe("admin authorization against full migration history and legacy grants", () => {
  it("denies manager self-promotion, owner deactivation and permission escalation", async () => {
    await actAs(db, manager);
    await db.exec("set role authenticated");
    try {
      expect((await db.query("select role from public.admin_profiles where id=$1", [manager.uid])).rows).toEqual([{ role: "manager" }]);
      await expect(db.query("update public.admin_profiles set role='owner' where id=$1", [manager.uid])).rejects.toThrow(/permission denied/);
      await expect(db.query("update public.admin_profiles set active=false where id=$1", [owner.uid])).rejects.toThrow(/permission denied/);
      expect((await db.query("update public.admin_role_permissions set allowed=false where role='manager' returning role")).rows).toHaveLength(0);
      await expect(db.exec("insert into public.admin_role_permissions(role,permission,allowed) values ('sales','manage_settings',true) on conflict(role,permission) do update set allowed=true")).rejects.toThrow(/row-level security/);
    } finally { await db.exec("reset role"); await actAs(db, system); }
  });

  it("preserves owner permission edits and blocks inactive owners immediately", async () => {
    await actAs(db, owner);
    await db.exec("set role authenticated");
    try {
      expect((await db.query("update public.admin_role_permissions set allowed=false where role='manager' and permission='manage_users' returning role")).rows).toHaveLength(1);
    } finally { await db.exec("reset role"); }
    await db.query("update public.admin_profiles set active=false where id=$1", [owner.uid]);
    await db.exec("set role authenticated");
    try {
      expect((await db.query("select public.is_daily_red_sea_admin() as allowed, public.admin_has_permission('settings') as settings")).rows).toEqual([{ allowed: false, settings: false }]);
      expect((await db.query("update public.admin_role_permissions set allowed=true where role='manager' returning role")).rows).toHaveLength(0);
    } finally {
      await db.exec("reset role");
      await db.query("update public.admin_profiles set active=true where id=$1", [owner.uid]);
      await actAs(db, system);
    }
  });
});
