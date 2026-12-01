import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  ADMIN_MATCHES_PAGE_SIZE,
  ADMIN_MATCH_SEARCH_MAX_LENGTH,
  adminMatchTotalPages,
  clampAdminMatchPage,
  clampAdminMatchPageSize,
  sanitizeAdminMatchSearch,
} from "../../src/lib/admin/admin-matches-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("daftar pertandingan admin dibatasi 20 per halaman", () => {
  assert.equal(ADMIN_MATCHES_PAGE_SIZE, 20);

  // Permintaan di atas 20 selalu dijepit ke 20.
  assert.equal(clampAdminMatchPageSize(100), 20);
  assert.equal(clampAdminMatchPageSize(7), 7);
  assert.equal(clampAdminMatchPageSize(0), 20);
  assert.equal(clampAdminMatchPageSize("abc"), 20);

  assert.equal(adminMatchTotalPages(0), 1);
  assert.equal(adminMatchTotalPages(20), 1);
  assert.equal(adminMatchTotalPages(21), 2);
  assert.equal(adminMatchTotalPages(345), 18);

  assert.equal(clampAdminMatchPage(0), 1);
  assert.equal(clampAdminMatchPage(-3), 1);
  assert.equal(clampAdminMatchPage(4), 4);
});

test("kata kunci pencarian dibersihkan sebelum dipakai di filter PostgREST", () => {
  // Koma, kurung, dan wildcard merusak sintaks `or()` sehingga dibuang.
  assert.equal(sanitizeAdminMatchSearch("Abdi, Wahab (host)"), "Abdi Wahab host");
  assert.equal(sanitizeAdminMatchSearch("100%_*"), "100");
  assert.equal(sanitizeAdminMatchSearch("  spasi   berlebih  "), "spasi berlebih");
  assert.equal(sanitizeAdminMatchSearch(null), "");
  assert.equal(sanitizeAdminMatchSearch(undefined), "");

  const long = "a".repeat(200);
  assert.equal(sanitizeAdminMatchSearch(long).length, ADMIN_MATCH_SEARCH_MAX_LENGTH);
});

test("pencarian global mencakup judul, nama pemain, dan nama host", async () => {
  const service = await read("src/lib/supabase/admin-service.ts");

  assert.match(service, /export async function listAdminMatches/);
  assert.match(service, /title\.ilike/);
  assert.match(service, /organizer_id\.in\./);
  assert.match(service, /id\.in\./);
  assert.match(service, /from\("public_players"\)/);
  assert.match(service, /host_name/);
  assert.match(service, /participant_names/);

  // Ukuran halaman dipaksa maksimal 20 di server.
  assert.match(service, /clampAdminMatchPageSize\(options\.pageSize\)/);
});

test("API admin memakai role admin dan mengembalikan total halaman", async () => {
  const route = await read("src/app/api/admin/matches/route.ts");
  assert.match(route, /requireApiRole\("admin"\)/);
  assert.match(route, /searchParams\.get\("q"\)/);
  assert.match(route, /searchParams\.get\("page"\)/);
  assert.match(route, /listAdminMatches/);
});

test("tab Manajemen Pertandingan punya kotak pencarian dan paginasi", async () => {
  const client = await read("src/app/admin/settings/AdminSettingsClient.tsx");

  assert.match(client, /Cari judul, nama pemain, atau host/);
  assert.match(client, /\/api\/admin\/matches\?/);
  assert.match(client, /paginationItems\(matchPage, matchTotalPages\)/);
  assert.match(client, /Maksimal 20 pertandingan per halaman/);
  // Tidak lagi memakai daftar 100 pertandingan dari server.
  assert.doesNotMatch(client, /initialMatches/);
});
