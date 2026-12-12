import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (relative) => readFile(new URL(relative, root), "utf8");

const migration = await read("supabase/migrations/00087_admin_delete_user.sql");
const route = await read("src/app/api/admin/users/[id]/route.ts");
const client = await read("src/app/admin/settings/AdminSettingsClient.tsx");
const page = await read("src/app/admin/settings/page.tsx");
const cleanup = await read("src/lib/storage/user-asset-cleanup.ts");

test("delete RPC is transactional, service-role only, and audits the action", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_delete_user\(/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_delete_user\(UUID, UUID\) TO service_role/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.admin_delete_user\(UUID, UUID\) FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /INSERT INTO public\.audit_logs/);
});

test("delete RPC blocks self, super admins, and owners of tournaments/communities", () => {
  assert.match(migration, /p_user_id = v_actor/);
  assert.match(migration, /r\.code = 'super_admin'/);
  assert.match(migration, /FROM public\.tournaments WHERE organizer_id = p_user_id/);
  assert.match(migration, /FROM public\.communities[\s\S]*owner_id = p_user_id OR admin_id = p_user_id/);
});

test("delete RPC is FK-safe for conversations, matches, results, and auth", () => {
  assert.match(migration, /DELETE FROM public\.conversations WHERE created_by = p_user_id/);
  assert.match(migration, /DELETE FROM public\.matches WHERE id = ANY\(v_match_ids\)/);
  assert.match(migration, /SET submitted_by = m\.organizer_id/);
  assert.match(migration, /DELETE FROM public\.users WHERE id = p_user_id/);
  assert.match(migration, /DELETE FROM auth\.users WHERE id = p_user_id/);
});

test("API route is super-admin only and cleans storage + recalculates MPR", () => {
  assert.match(route, /requireApiRole\("super_admin"\)/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /rpc\("admin_delete_user"/);
  assert.match(route, /deleteUserStorageAssets/);
  assert.match(route, /rpc\("mpr_recalculate_all_players"\)/);
  assert.match(cleanup, /avatars/);
  assert.match(cleanup, /match-proofs/);
});

test("admin settings tab is renamed and offers the delete dialog to super admins", () => {
  assert.match(client, />Manajemen User</);
  assert.match(client, />Daftar User</);
  assert.match(client, /canDeleteUsers/);
  assert.match(client, /currentUserId/);
  assert.match(client, /Hapus akun pengguna\?/);
  assert.match(client, /\/api\/admin\/users\/\$\{deleteTarget\.id\}/);
  // Self and other super admins cannot be deleted from the UI.
  assert.match(client, /user\.id !== currentUserId && !user\.is_super_admin/);
  assert.match(page, /hasRole\(roles, "super_admin"\)/);
});