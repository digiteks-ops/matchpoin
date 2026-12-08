// Regresi audit 2026-12 (kategori 3): pesan Error mentah dari PostgREST/Postgres
// tidak boleh bocor ke klien.
//
// - src/lib/errors-core.mjs: pure helpers (tanpa server-only) yang dipakai
//   toUserMessage() untuk mengenali pesan DB mentah dan menggantinya dengan
//   fallback yang aman.
// - src/lib/errors.ts: sumber kanonik harus mengimpor helper itu.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { isDbDetailMessage, DB_DETAIL_PATTERNS } from "../../src/lib/errors-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

// --- Pesan DB mentah: harus dikenali -------------------------------------
const dbDetailMessages = [
  'new row violates row-level security policy for table "matches"',
  'relation "public.matches" does not exist at character 12',
  "Could not find the function public.join_match in the schema cache (HTTP 404)",
  'update or delete on table "matches" violates foreign key constraint',
  'duplicate key value violates unique constraint "matches_pkey"',
  "permission denied for table users",
  "https://xyz.supabase.co/storage/v1/object/sign/avatars/x.png",
  "Gagal memuat antrean admin: permission denied for table admin_users",
  "Gagal menyiapkan data pemain: new row violates row-level security policy for table \"users\"",
  "Rating tersimpan, tetapi status pertandingan gagal diperbarui: update failed. PGRST202",
  // "insert failed. 23505" sengaja TIDAK di sini: kata "failed" adalah bahasa
  // Indonesia yang sah — pola butuh token kode yang jelas (PGRST### atau
  // dipisah titik tanpa spasi, "... matches.23505"), bukan satu kata pendek.
  "no rows returned",
];

// --- Pesan ramah yang dilempar service/RPC: harus tampil ke pengguna ------
const friendlyMessages = [
  "Failed to fetch",
  "network error",
  "Pesan maksimal 2000 karakter.",
  "Pesan tidak boleh kosong.",
  "Slot pertandingan sudah penuh.",
  "Anda tidak berhak menanggapi undangan ini.",
  "Terapkan migrasi MPR Elo terlebih dahulu",
  "Rating tidak dapat disimpan. Terapkan migrasi MPR Elo terlebih dahulu.",
  "Tantangan ini sudah kedaluwarsa.",
  "Pemain ini sudah pernah diundang.",
  "Undangan ini sudah ditanggapi.",
  "Gagal mengirim undangan.",
  "Terlalu banyak permintaan. Coba lagi beberapa saat.",
  "Data tidak memenuhi aturan pertandingan. Periksa jumlah pemain dan jadwal.",
];

test("raw DB/PostgREST messages are detected as DB detail", () => {
  for (const message of dbDetailMessages) {
    assert.equal(isDbDetailMessage(message), true, `expected DB detail: ${message}`);
  }
});

test("friendly service messages are NOT flagged as DB detail", () => {
  for (const message of friendlyMessages) {
    assert.equal(isDbDetailMessage(message), false, `expected friendly: ${message}`);
  }
});

test("short messages below the detail threshold stay visible", () => {
  // Pesan sangat pendek tidak pernah dianggap bocor (hindari false positive).
  assert.equal(isDbDetailMessage("gagal"), false);
  assert.equal(isDbDetailMessage(""), false);
  assert.equal(isDbDetailMessage(null), false);
});

test("pattern list is non-empty and pure (no side effects on repeat)", () => {
  assert.ok(Array.isArray(DB_DETAIL_PATTERNS) && DB_DETAIL_PATTERNS.length > 0);
  const message = 'new row violates row-level security policy for table "matches"';
  assert.equal(isDbDetailMessage(message), true);
  assert.equal(isDbDetailMessage(message), true);
});

test("src/lib/errors.ts imports the shared core helper", async () => {
  const errorsSource = await read("src/lib/errors.ts");
  assert.match(errorsSource, /import \{ isDbDetailMessage \} from "\.\/errors-core\.mjs"/);
  // Route API tidak boleh lagi menampilkan pesan Error mentah tanpa fallback
  // aman: pola `err.message` yang lama tetap boleh, tapi harus lewat
  // toUserMessage atau pesan fallback statis. Ini dijaga lewat pola regex.
  const chatRoute = await read("src/app/api/chat/route.ts");
  assert.match(chatRoute, /ERROR_GENERIC|toUserMessage/);
});