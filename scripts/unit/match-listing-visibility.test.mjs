import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  filterAvailableListing,
  filterSeedMatches,
  isInAvailableListing,
  isSeedMatch,
} from "../../src/lib/matches/listing-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

// ---------------------------------------------------------------------------
// Runtime: predikat visibilitas daftar tersedia (C-3 / P0-3).
// Pertandingan penuh TIDAK boleh tampil di daftar tersedia secara default;
// hanya muncul lewat filter eksplisit "tampilkan yang penuh".
// ---------------------------------------------------------------------------

test("daftar default menyembunyikan pertandingan penuh", () => {
  assert.equal(isInAvailableListing("open"), true);
  assert.equal(isInAvailableListing("full"), false);
  // Status lain (in_progress dsb.) tidak disaring oleh aturan ini.
  assert.equal(isInAvailableListing("in_progress"), true);
  assert.equal(isInAvailableListing(undefined), true);
});

test("opt-in includeFull memperlihatkan pertandingan penuh", () => {
  assert.equal(isInAvailableListing("full", { includeFull: true }), true);
  assert.equal(isInAvailableListing("open", { includeFull: true }), true);
  // Nilai non-true tidak mengaktifkan opt-in.
  assert.equal(isInAvailableListing("full", { includeFull: "1" }), false);
  assert.equal(isInAvailableListing("full", {}), false);
});

test("filterAvailableListing menyaring list campuran sesuai opt-in", () => {
  const list = [
    { id: "a", status: "open" },
    { id: "b", status: "full" },
    { id: "c", status: "open" },
    { id: "d", status: "full" },
  ];

  const visibleDefault = filterAvailableListing(list);
  assert.deepEqual(
    visibleDefault.map((match) => match.id),
    ["a", "c"]
  );

  const visibleOptIn = filterAvailableListing(list, { includeFull: true });
  assert.equal(visibleOptIn.length, 4);

  // Input defensif: bukan array -> list kosong.
  assert.deepEqual(filterAvailableListing(null), []);
  assert.deepEqual(filterAvailableListing(undefined, { includeFull: true }), []);
});

// ---------------------------------------------------------------------------
// Source: kunci wiring agar regresi tidak lolos tanpa sengaja.
// ---------------------------------------------------------------------------

test("getOpenMatches mengecualikan match penuh dari daftar default", async () => {
  const service = await read("src/lib/services/match-service.ts");

  // Filter opt-in tersedia pada OpenMatchFilters.
  assert.match(service, /includeFull\?: boolean/);

  // Daftar tersedia disaring lewat helper listing-core, dengan opt-in diteruskan.
  assert.match(service, /filterAvailableListing\(upcoming, \{ includeFull: filters\.includeFull \}\)/);

  // Query DB tetap mengambil open+full (status efektif dihitung saat hydration;
  // menyaring `full` di level DB akan menyembunyikan laga yang sudah ada slot).
  const getOpenMatches = service.match(
    /export async function getOpenMatches[\s\S]*?\n\}/
  )?.[0];
  assert.ok(getOpenMatches, "getOpenMatches tidak ditemukan");
  assert.match(getOpenMatches, /\.in\("status", \["open", "full"\]\)/);
});

test("halaman /matches menyediakan filter eksplisit 'tampilkan yang penuh'", async () => {
  const page = await read("src/app/matches/page.tsx");

  // searchParams includeFull dibaca dan diteruskan ke service.
  assert.match(page, /includeFull/);
  assert.match(page, /getOpenMatches\(\d+, \{[\s\S]*?includeFull,/);

  // Form filter lanjutan memiliki checkbox dengan nama includeFull.
  const filter = await read("src/components/matches/match-advanced-filter.tsx");
  assert.match(filter, /name="includeFull"/);
  assert.match(filter, /type="checkbox"/);
  assert.match(filter, /Tampilkan yang penuh/);

  // Secara default (tanpa parameter) filter tidak aktif: defaultChecked hanya
  // mengikuti state includeFull yang dibaca dari searchParams.
  assert.match(filter, /defaultChecked=\{includeFull\}/);
});

// ---------------------------------------------------------------------------
// T2: laga seed/uji (metadata.seed = "dummy") tidak tampil di permukaan publik.
// ---------------------------------------------------------------------------

test("isSeedMatch mengenali laga seed dan defensif terhadap metadata aneh", () => {
  assert.equal(isSeedMatch({ metadata: { seed: "dummy" } }), true);
  assert.equal(isSeedMatch({ metadata: { seed: "real" } }), false);
  assert.equal(isSeedMatch({ metadata: {} }), false);
  assert.equal(isSeedMatch({ metadata: null }), false);
  assert.equal(isSeedMatch({ metadata: "dummy" }), false);
  assert.equal(isSeedMatch({ metadata: ["dummy"] }), false);
  assert.equal(isSeedMatch(null), false);
  assert.equal(isSeedMatch(undefined), false);
});

test("filterSeedMatches membuang laga seed dari daftar", () => {
  const list = [
    { id: "a", metadata: { seed: "dummy" } },
    { id: "b", metadata: {} },
    { id: "c" },
  ];
  assert.deepEqual(
    filterSeedMatches(list).map((match) => match.id),
    ["b", "c"]
  );
  assert.deepEqual(filterSeedMatches(null), []);
});

test("getOpenMatches membuang laga seed sebelum hydration", async () => {
  const service = await read("src/lib/services/match-service.ts");
  assert.match(
    service,
    /filterSeedMatches\(\(matches \?\? \[\]\) as unknown as MatchRow\[\]\)/
  );
});

test("jadwal beranda membuang laga seed", async () => {
  const core = await read("src/lib/matches/home-schedule-core.mjs");
  assert.match(core, /import \{ isSeedMatch \} from "\.\/listing-core\.mjs"/);
  assert.match(core, /\.filter\(\(match\) => !isSeedMatch\(match\)\)/);
});

// ---------------------------------------------------------------------------
// T1: akun dummy disembunyikan dari permukaan publik pemain.
// ---------------------------------------------------------------------------

test("direktori/leaderboard/pencarian chat menyaring akun dummy", async () => {
  const service = await read("src/lib/supabase/public-player-service.ts");
  // Filter dipasang di applyPublicPlayerFilters sehingga berlaku untuk COUNT
  // maupun pembacaan halaman (direktori, leaderboard, chat search).
  assert.match(service, /query = query\.eq\("is_dummy", false\)/);
});

test("halaman detail pemain tidak menampilkan akun dummy", async () => {
  const detail = await read("src/app/players/[id]/page.tsx");
  assert.match(detail, /\.eq\("user_id", playerId\)\s*\.eq\("is_dummy", false\)/);
});

// ---------------------------------------------------------------------------
// Phase 2 audit (Part C): laga penuh tidak lagi menyembunyikan aksi sama
// sekali — tombol penggabungan diganti tombol dinonaktifan "Slot penuh"
// (mobile + desktop) supaya pemain tahu laga masih bisa dibuka host.
// ---------------------------------------------------------------------------

test("halaman detail menampilkan tombol 'Slot penuh' nonaktif saat penuh", async () => {
  const detail = await read("src/components/matches/match-detail-client.tsx");

  // Kartu aksi ikut dirender untuk laga penuh (status efektif), bukan disembunyikan.
  assert.match(detail, /match\.status === "open" \|\| match\.status === "full"/);

  // Tombol disabled "Slot penuh" kini ditulis sekali di konten Aksi bersama
  // yang dipakai versi mobile dan desktop.
  const fullButtons =
    detail.match(/disabled>\s*<Users className="w-4 h-4 mr-2" \/>\s*Slot penuh/g) ?? [];
  assert.equal(fullButtons.length, 1);
});
