import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const migration = await read(
  "supabase/migrations/00095_admin_delete_match_pending_result.sql"
);
const service = await read("src/lib/services/match-delete-service.ts");
const adminRoute = await read("src/app/api/admin/matches/[id]/route.ts");
const hostRoute = await read("src/app/api/host/matches/[id]/route.ts");
const adminClient = await read("src/app/admin/settings/AdminSettingsClient.tsx");
const hostList = await read("src/components/matches/host-match-list.tsx");
const hostPage = await read("src/app/host/matches/page.tsx");
const hostListService = await read("src/lib/services/host-match-list-service.ts");

test("RPC hapus pertandingan transaksional dan hanya untuk service_role", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_delete_match\(/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.admin_delete_match\(UUID, UUID, TEXT\) TO service_role/);
  assert.match(
    migration,
    /REVOKE ALL ON FUNCTION public\.admin_delete_match\(UUID, UUID, TEXT\) FROM PUBLIC, anon, authenticated/
  );
  assert.match(migration, /INSERT INTO public\.audit_logs/);
  assert.match(migration, /'match\.delete'/);
});

test("RPC mengizinkan Super Admin untuk semua match, host hanya hasil non-final", () => {
  assert.match(migration, /has_role\(v_actor, 'super_admin'\)/);
  assert.match(migration, /v_match\.organizer_id <> v_actor/);
  // Host boleh menghapus hasil pending, tetapi tidak hasil final/ditinjau.
  assert.match(
    migration,
    /status IN \('confirmed', 'under_review', 'disputed'\)/
  );
  assert.match(
    migration,
    /Pertandingan yang sudah dikonfirmasi atau sedang ditinjau hasilnya tidak dapat dihapus/
  );
  assert.match(migration, /Pertandingan turnamen hanya dapat dihapus Super Admin/);
});

test("RPC menghapus rating_history, mengembalikan EXP, dan membersihkan turunan", () => {
  // rating_history tidak punya FK ke matches, jadi harus dihapus eksplisit.
  assert.match(migration, /DELETE FROM public\.rating_history WHERE match_id = p_match_id/);
  assert.match(migration, /FROM public\.match_exp_awards/);
  assert.match(migration, /SET total_exp = GREATEST\(0, total_exp - v_exp_reversal\)/);
  assert.match(migration, /DELETE FROM public\.conversations WHERE match_id = p_match_id/);
  assert.match(migration, /DELETE FROM public\.notifications WHERE reference_id = p_match_id/);
  assert.match(migration, /DELETE FROM public\.matches WHERE id = p_match_id/);
});

test("service menghapus storage lalu menghitung ulang MPR pemain terdampak", () => {
  assert.match(service, /recalculatePlayersFromHistory/);
  assert.match(service, /from\("match_results"\)/);
  assert.match(service, /MATCH_PROOF_BUCKET/);
  assert.match(service, /readGroupPhoto/);
  assert.match(service, /rpc\("admin_delete_match"/);
  // Konfirmasi ketik judul divalidasi di server, bukan hanya di UI.
  assert.match(service, /confirmTitle/);
});

test("route admin khusus super_admin dan mewajibkan alasan + judul", () => {
  assert.match(adminRoute, /requireApiRole\("super_admin"\)/);
  assert.match(adminRoute, /export async function DELETE/);
  assert.match(adminRoute, /Alasan penghapusan wajib diisi/);
  assert.match(adminRoute, /confirmTitle/);
});

test("route host hanya butuh role host; RPC menegakkan kepemilikan", () => {
  assert.match(hostRoute, /requireApiRole\("host"\)/);
  assert.match(hostRoute, /export async function DELETE/);
  assert.match(hostRoute, /deleteMatch/);
});

test("UI admin punya tombol Hapus dan dialog konfirmasi ketik judul + alasan", () => {
  assert.match(adminClient, /openMatchDeleteDialog/);
  assert.match(adminClient, /Hapus pertandingan\?/);
  assert.match(adminClient, /\/api\/admin\/matches\/\$\{matchDeleteTarget\.id\}/);
  assert.match(adminClient, /Alasan penghapusan \(untuk audit\)/);
  assert.match(adminClient, /canDeleteUsers && \(/);
});

test("host melihat daftar match buatannya tanpa aksi hapus permanen", () => {
  assert.match(hostListService, /export async function listHostCreatedMatches/);
  assert.match(hostListService, /\.eq\("organizer_id", hostId\)/);
  // Penghapusan bukan lagi aksi di daftar host; pembatalan lewat kartu Aksi
  // detail laga, dan hapus draft lewat panel rotasi/Mexicano.
  assert.doesNotMatch(hostList, /api\/host\/matches/);
  assert.doesNotMatch(hostList, /Hapus Permanen/);
  // Halaman hub lama hidup sebagai pengalihan ke dasbor host.
  assert.match(hostPage, /redirect\("\/host"\)/);
});