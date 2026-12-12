import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const reviewClient = await read("src/app/admin/sengketa/AdminReviewClient.tsx");
const reviewPage = await read("src/app/admin/sengketa/page.tsx");
const resolveRoute = await read("src/app/api/admin/matches/[id]/resolve/route.ts");
const reviewService = await read("src/lib/services/admin-review-service.ts");
const vercelConfig = JSON.parse(await read("vercel.json"));

test("empty state bagian hasil terkonfirmasi memakai jumlah hasil terkonfirmasi", () => {
  // Regresi: dulu kondisinya `total === 0` (disputed + confirmed), sehingga
  // grid kosong tampil tanpa empty state saat hanya ada sanggahan.
  assert.doesNotMatch(reviewClient, /total === 0/);
  assert.doesNotMatch(reviewClient, /const total = useMemo/);
  assert.match(reviewClient, /queue\.confirmed\.length === 0 \?/);
  assert.match(reviewClient, /Belum ada hasil terkonfirmasi/);
  assert.match(reviewClient, /queue\.disputed\.length === 0 \?/);
});

test("empty state punya komponen konsisten untuk kedua bagian", () => {
  assert.match(reviewClient, /function EmptyState\(/);
  assert.match(reviewClient, /<EmptyState[\s\S]*?title="Tidak ada sanggahan yang menunggu"/);
  assert.match(reviewClient, /<EmptyState[\s\S]*?title="Belum ada hasil terkonfirmasi dalam 24 jam terakhir"/);
  // Jumlah hasil terkonfirmasi juga ditampilkan di judul bagian.
  assert.match(reviewClient, /queue\.confirmed\.length\}\s*<\/Badge>/);
});

test("halaman peninjauan hanya untuk admin dan menampilkan antrean", () => {
  assert.match(reviewPage, /requirePageRole\("admin", "\/admin\/sengketa"\)/);
  assert.match(reviewPage, /getAdminReviewQueue\(\)/);
  assert.match(reviewPage, /<AdminReviewClient queue=\{queue\} \/>/);
});

test("antrean admin memuat sanggahan dan hasil terkonfirmasi terbaru", () => {
  assert.match(reviewService, /loadReviewMatches\(\["disputed"\], 200\)/);
  assert.match(reviewService, /loadReviewMatches\(\["confirmed"\], 100\)/);
  assert.match(reviewService, /CONFIRMED_RECENT_WINDOW_MS/);
  assert.match(reviewService, /\.is\("reversed_at", null\)/);
});

test("route keputusan admin hanya menerima tiga aksi yang didukung", () => {
  assert.match(resolveRoute, /requireApiRole\("admin"\)/);
  assert.match(resolveRoute, /action !== "confirm" && action !== "void" && action !== "change_winner"/);
  assert.match(resolveRoute, /adminResolveMatch\(/);
});

test("notifikasi keputusan admin membaca pertandingan lewat service role", async () => {
  // Regresi: tantangan bersifat privat, jadi klien sesi admin (RLS) tidak
  // menemukan baris `matches` dan notifikasi result_resolved hilang tanpa
  // error ke pengguna. Konteks untuk notifikasi harus memakai admin client.
  const ratingService = await read("src/lib/services/rating-service.ts");
  assert.match(ratingService, /const adminClient = createAdminClient\(\);/);
  assert.match(ratingService, /getMatchContext\(matchId, adminClient( \?\? undefined)?\)/);
  assert.match(ratingService, /applyVerifiedMatchRatings\(matchId, adminClient/);
});

test("cron kedaluwarsa tantangan terdaftar bersama auto-confirm", () => {
  const paths = vercelConfig.crons.map((entry) => entry.path);
  assert.deepEqual(paths, [
    "/api/cron/auto-confirm",
    "/api/cron/expire-challenges",
    "/api/cron/expire-stale-matches",
    "/api/cron/whatsapp-outbox",
  ]);
  for (const entry of vercelConfig.crons) {
    assert.match(entry.schedule, /^\S+ \S+ \S+ \S+ \S+$/);
  }
});
