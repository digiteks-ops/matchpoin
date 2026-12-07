import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  filterAvailableListing,
  isInAvailableListing,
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
  assert.match(page, /getOpenMatches\(50, \{[\s\S]*?includeFull,/);

  // FilterForm memiliki checkbox dengan nama includeFull.
  assert.match(page, /name="includeFull"/);
  assert.match(page, /type="checkbox"/);
  assert.match(page, /Tampilkan yang penuh/);

  // Secara default (tanpa parameter) filter tidak aktif: defaultChecked hanya
  // mengikuti state includeFull yang dibaca dari searchParams.
  assert.match(page, /defaultChecked=\{includeFull\}/);
});
