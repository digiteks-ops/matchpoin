import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const form = await read("src/components/matches/create-match-form.tsx");
const migration = await read("supabase/migrations/00071_confirmed_player_count.sql");

test("form hanya menawarkan kategori Tunggal dan Ganda", () => {
  assert.match(form, /label: "Tunggal"/);
  assert.match(form, /label: "Ganda"/);
  // Opsi lama (kategori per gender / lawan langsung) tidak boleh muncul lagi.
  assert.doesNotMatch(form, /label: "Ganda Putra"/);
  assert.doesNotMatch(form, /label: "Lawan Langsung"/);
  assert.doesNotMatch(form, /label: "Pilih Lawan"/);
});

test("form hanya menawarkan mode Tantang dan Open Match", () => {
  assert.match(form, /label: "Tantang"/);
  assert.match(form, /label: "Open Match"/);
  assert.doesNotMatch(form, /SinglesMode/);
});

test("Open Match mengirim matchType open, bukan private", () => {
  // Bug lama: payload selalu "private" sehingga Open Match tunggal ditolak
  // dengan pesan "Pilih lawan...".
  assert.match(form, /matchType: isChallengeMatch \? "private" : "open"/);
  assert.doesNotMatch(form, /matchType: "private"/);
});

test("Open Match tidak membawa lawan manual", () => {
  assert.match(form, /if \(createMode === "open"\) \{\s*setOpponentUserId\(""\);/);
});

test("trigger penghitung pemain hanya menghitung baris terkonfirmasi", () => {
  // Bug lama: setiap baris (termasuk pending/invited) menambah current_players
  // lalu CHECK valid_player_count menolak permohonan berikutnya.
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.update_match_player_count/);
  assert.match(
    migration,
    /OR COALESCE\(mp\.metadata ->> 'status', 'confirmed'\) = 'confirmed'/
  );
  assert.doesNotMatch(migration, /current_players = current_players \+ 1/);
});

test("join_match membaca kapasitas dari kategori lebih dulu", () => {
  assert.match(migration, /v_category LIKE '%doubles%' OR v_kind = 'double'/);
  assert.match(migration, /SET current_players = COALESCE\(/);
});
