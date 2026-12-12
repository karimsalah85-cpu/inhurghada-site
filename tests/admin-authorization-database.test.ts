import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Exercise the exact migration with a synthetic bootstrap recipient, never live account data.
const migration = readFileSync(new URL("../supabase/migrations/20261212115655_admin_profile_authorization.sql", import.meta.url), "utf8")
  .replace(/where lower\(u.email\) = '[^']+'/i, "where lower(u.email) = 'bootstrap@example.test'")
  .replace(/where lower\(email\) = '[^']+'/i, "where lower(email) = 'bootstrap@example.test'");
let db: PGlite;
const bootstrap = "10000000-0000-4000-8000-000000000001";
const outsider = "20000000-0000-4000-8000-000000000002";
const inactive = "30000000-0000-4000-8000-000000000003";
const sales = "40000000-0000-4000-8000-000000000004";

async function asUser(id: string, email: string) {
  await db.query("select set_config('test.uid', $1, false), set_config('test.email', $2, false)", [id, email]);
  return (await db.query<{ admin: boolean; settings: boolean; bookings: boolean }>("select public.is_daily_red_sea_admin() as admin, public.admin_has_permission('settings') as settings, public.admin_has_permission('bookings') as bookings")).rows[0];
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key, email text);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select jsonb_build_object('email', current_setting('test.email', true), 'app_metadata', jsonb_build_object('admin_role','owner')) $$;
    create table public.admin_profiles (id uuid primary key references auth.users(id), email text unique, role text, active boolean);
    create table public.admin_role_permissions (role text, permission text, allowed boolean);
    alter table public.admin_profiles enable row level security;
    alter table public.admin_role_permissions enable row level security;
    create policy "Staff reads own profile" on public.admin_profiles for select to authenticated using (id=auth.uid());
    grant usage on schema public, auth to authenticated;
    grant all on public.admin_profiles to authenticated;
    grant select, insert, update, delete on public.admin_role_permissions to authenticated;
    insert into auth.users values
      ('${bootstrap}', 'bootstrap@example.test'), ('${outsider}', 'outsider@example.test'),
      ('${inactive}', 'inactive@example.test'), ('${sales}', 'sales@example.test');
    insert into public.admin_profiles values ('${inactive}', 'inactive@example.test', 'owner', false), ('${sales}', 'sales@example.test', 'sales', true);
    insert into public.admin_role_permissions values ('sales','edit_bookings',true), ('sales','manage_settings',false);
  `);
  await db.exec(migration);
  await db.exec('create policy "Staff reads role permissions" on public.admin_role_permissions for select to authenticated using (public.is_daily_red_sea_admin())');
});
afterAll(async () => { await db?.close(); });

describe("admin profile authorization migration", () => {
  it("inserts the missing owner, then aborts instead of changing an existing inactive profile", async () => {
    expect((await db.query("select role, active from public.admin_profiles where id=$1", [bootstrap])).rows).toEqual([{ role: "owner", active: true }]);
    await db.query("update public.admin_profiles set role='sales',active=false where id=$1", [bootstrap]);
    await expect(db.exec(migration)).rejects.toThrow(/active owner profile is required/);
    await db.exec("rollback");
    expect((await db.query("select role, active from public.admin_profiles where id=$1", [bootstrap])).rows).toEqual([{ role: "sales", active: false }]);
    await db.query("update public.admin_profiles set role='owner',active=true where id=$1", [bootstrap]);
  });

  it("denies the bootstrap email and owner metadata without a matching profile", async () => {
    expect(await asUser(outsider, "bootstrap@example.test")).toEqual({ admin: false, settings: false, bookings: false });
  });

  it("allows an active owner regardless of JWT email", async () => {
    expect(await asUser(bootstrap, "unrelated@example.test")).toEqual({ admin: true, settings: true, bookings: true });
  });

  it("denies inactive owners even with the bootstrap email", async () => {
    expect(await asUser(inactive, "bootstrap@example.test")).toEqual({ admin: false, settings: false, bookings: false });
  });

  it("preserves live role permission mappings rather than JWT owner claims", async () => {
    expect(await asUser(sales, "bootstrap@example.test")).toEqual({ admin: true, settings: false, bookings: true });
  });

  it("prevents direct REST-equivalent profile escalation despite legacy grants", async () => {
    await asUser(sales, "sales@example.test");
    await db.exec("set role authenticated");
    try {
      await expect(db.query("update public.admin_profiles set role='owner' where id=$1", [sales])).rejects.toThrow(/permission denied/);
      await expect(db.query("update public.admin_profiles set active=false where id=$1", [bootstrap])).rejects.toThrow(/permission denied/);
    } finally { await db.exec("reset role"); }
  });

  it("prevents managers from granting themselves permissions while preserving owner edits", async () => {
    await db.query("update public.admin_profiles set role='manager' where id=$1", [sales]);
    await db.exec("insert into public.admin_role_permissions values ('manager','manage_users',true),('manager','manage_finance',false)");
    await asUser(sales, "manager@example.test");
    await db.exec("set role authenticated");
    try {
      expect((await db.query("update public.admin_role_permissions set allowed=true where role='manager' and permission='manage_finance' returning role")).rows).toHaveLength(0);
      await expect(db.exec("insert into public.admin_role_permissions values ('manager','manage_settings',true)")).rejects.toThrow(/row-level security/);
    } finally { await db.exec("reset role"); }
    await asUser(bootstrap, "owner@example.test");
    await db.exec("set role authenticated");
    try {
      expect((await db.query("update public.admin_role_permissions set allowed=true where role='manager' and permission='manage_finance' returning role")).rows).toHaveLength(1);
    } finally { await db.exec("reset role"); }
    await db.query("update public.admin_profiles set role='sales' where id=$1", [sales]);
  });

  it("denies an absent subject", async () => {
    expect(await asUser("", "bootstrap@example.test")).toEqual({ admin: false, settings: false, bookings: false });
  });

  it("keeps both helpers security-definer with an empty search path and denies anonymous execution", async () => {
    const { rows } = await db.query<{ prosecdef: boolean; proconfig: string[]; anon: boolean; authenticated: boolean }>(`select p.prosecdef,p.proconfig,
      has_function_privilege('anon',p.oid,'EXECUTE') as anon,
      has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname in ('is_daily_red_sea_admin','admin_has_permission')`);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.prosecdef).toBe(true);
      expect(row.proconfig).toEqual(['search_path=""']);
      expect(row.anon).toBe(false);
      expect(row.authenticated).toBe(true);
    }
  });
});
