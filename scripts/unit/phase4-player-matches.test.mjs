import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  CHALLENGE_STATUS_LABELS,
  MAX_ACTIVE_CHALLENGES,
  SAME_PAIR_MAX_MATCHES,
  canRespondToChallenge,
  exceedsPairLimit,
  isChallengeExpired,
  isWithinRatingRange,
  matchStartInstant,
  normalizeRatingRange,
  ratingRangeLabel,
} from "../../src/lib/matches/challenge-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("tantangan kedaluwarsa tepat saat jadwal pertandingan lewat", () => {
  const start = matchStartInstant("2026-11-30", "16:00");
  assert.ok(start);
  assert.equal(start.toISOString(), "2026-11-30T08:00:00.000Z");
  assert.equal(
    isChallengeExpired("2026-11-30", "16:00", new Date("2026-11-30T07:59:59Z")),
    false
  );
  assert.equal(
    isChallengeExpired("2026-11-30", "16:00", new Date("2026-11-30T08:00:00Z")),
    true
  );
  assert.equal(matchStartInstant("bukan-tanggal", "16:00"), null);
});

test("hanya penerima tantangan yang masih aktif yang boleh menerima/menolak", () => {
  const base = {
    isChallenge: true,
    isInvitee: true,
    participantStatus: "invited",
    status: "open",
    matchDate: "2099-01-01",
    startTime: "16:00",
  };
  assert.equal(canRespondToChallenge(base).allowed, true);

  assert.equal(canRespondToChallenge({ ...base, isChallenge: false }).allowed, false);
  assert.equal(canRespondToChallenge({ ...base, isInvitee: false }).allowed, false);
  assert.equal(
    canRespondToChallenge({ ...base, participantStatus: "confirmed" }).allowed,
    false
  );
  assert.equal(canRespondToChallenge({ ...base, status: "cancelled" }).allowed, false);
  assert.equal(
    canRespondToChallenge({
      ...base,
      matchDate: "2020-01-01",
      startTime: "16:00",
    }).allowed,
    false
  );
});

test("rentang MPR dinormalisasi dan dievaluasi di server", () => {
  assert.deepEqual(normalizeRatingRange(1400, 1000), { min: 1000, max: 1400 });
  assert.deepEqual(normalizeRatingRange("", ""), { min: 0, max: 0 });
  assert.equal(isWithinRatingRange(1200, 1000, 1400), true);
  assert.equal(isWithinRatingRange(999, 1000, 1400), false);
  assert.equal(isWithinRatingRange(1401, 1000, 1400), false);
  assert.equal(isWithinRatingRange(1200, null, null), true);
  // Phase 2 audit: rentang host adalah rekomendasi, bukan gerbang — label
  // menyebut "Disarankan" dan rentang default (0–4999) berarti semua level.
  assert.equal(ratingRangeLabel(1000, 1400), "Disarankan MPR 1.000–1.400");
  assert.equal(ratingRangeLabel(null, null), "Semua level");
  assert.equal(ratingRangeLabel(0, 4999), "Semua level");
  assert.equal(ratingRangeLabel(1200, 4999), "Disarankan MPR ≥ 1.200");
  assert.equal(ratingRangeLabel(0, 1800), "Disarankan MPR ≤ 1.800");
});

test("dua pertandingan dengan lawan sama dalam 7 hari masih diperbolehkan", () => {
  const now = new Date("2026-11-29T00:00:00Z");
  const twice = [
    { opponentId: "a", playedAt: "2026-11-28T00:00:00Z" },
    { opponentId: "a", playedAt: "2026-11-27T00:00:00Z" },
  ];
  // Dua kali dalam sepekan tidak lagi dianggap masalah.
  assert.equal(exceedsPairLimit(twice, now), false);
  assert.equal(
    exceedsPairLimit([{ opponentId: "a", playedAt: "2026-10-01T00:00:00Z" }], now),
    false
  );
  // Baru pertandingan ketiga yang ditandai.
  assert.equal(
    exceedsPairLimit(
      [...twice, { opponentId: "a", playedAt: "2026-11-26T00:00:00Z" }],
      now
    ),
    true
  );
  assert.equal(SAME_PAIR_MAX_MATCHES, 3);
});

test("server tidak membatasi bermain dengan pemain yang sama dalam 7 hari", async () => {
  const service = await read("src/lib/services/match-service.ts");
  assert.doesNotMatch(service, /assertChallengePairLimit/);
  assert.doesNotMatch(service, /7 hari terakhir\. Coba lagi/);
});

test("label status tantangan tersedia dalam Bahasa Indonesia", () => {
  assert.equal(CHALLENGE_STATUS_LABELS.expired, "Kedaluwarsa");
  assert.equal(CHALLENGE_STATUS_LABELS.declined, "Ditolak");
  assert.equal(CHALLENGE_STATUS_LABELS.open, "Menunggu Jawaban");
  assert.equal(MAX_ACTIVE_CHALLENGES, 5);
});

test("form buat pertandingan mengirim mode tantangan, rentang MPR, dan komunitas", async () => {
  const form = await read("src/components/matches/create-match-form.tsx");
  // Phase 1: hanya dua mode (Tantang / Open Match), berlaku untuk tunggal & ganda.
  assert.match(form, /inviteOpponent: !isAdmin && isChallengeMatch/);
  assert.match(form, /minRating: parsedMin \?\? undefined/);
  assert.match(form, /maxRating: parsedMax \?\? undefined/);
  assert.match(form, /communityId: isAdmin \? undefined : communityId \|\| undefined/);
  assert.match(form, /Open Match/);
  assert.match(form, /Tantang/);
});

test("daftar open match punya filter tanggal dan rentang MPR", async () => {
  const page = await read("src/app/matches/page.tsx");
  assert.match(page, /getOpenMatches\(\d+, \{/);
  assert.match(page, /minRating/);
  assert.match(page, /maxRating/);
  assert.match(page, /\/matches\/mine/);

  // Pemilih hari (mulai hari ini) ada di komponen daftar pertandingan.
  const browser = await read("src/components/matches/match-browser.tsx");
  assert.match(browser, /buildDateStrip\(today, \{ days: MAX_STRIP_DAYS \}\)/);
  assert.match(browser, /selectedDate/);
});

test("halaman Pertandingan Saya mengelompokkan status dan menyertakan tantangan", async () => {
  const page = await read("src/app/matches/mine/page.tsx");
  assert.match(page, /getMyMatches\(user\.id, 50, \{ includeInvited: true, includePast: true \}\)/);
  assert.match(page, /Tantangan Menunggu Jawaban/);
  assert.match(page, /Menunggu Konfirmasi Hasil/);
  assert.match(page, /Menunggu Hasil/);
  assert.match(page, /Selesai/);
});

test("pembatalan mengizinkan peserta sebelum jadwal dan menolak setelah mulai", async () => {
  const service = await read("src/lib/services/match-service.ts");
  const cancel = service.match(/export async function cancelOpenMatch[\s\S]*?\n\}/)?.[0];
  assert.ok(cancel, "cancelOpenMatch tidak ditemukan");
  assert.match(cancel, /isOrganizer/);
  assert.match(cancel, /isParticipant/);
  assert.match(cancel, /Pertandingan sudah dimulai/);
});

test("hasil tidak bisa dikirim tanpa foto dan konfirmasi ketentuan", async () => {
  const route = await read("src/app/api/matches/[id]/submit-result/route.ts");
  assert.match(route, /photoProofPaths/);
  assert.match(route, /payload\.photoConfirmed !== true/);
  assert.match(route, /Foto bukti hasil pertandingan wajib diunggah/);

  const rating = await read("src/lib/services/rating-service.ts");
  assert.match(rating, /photo_proofs: proofs/);
  assert.match(rating, /hydrateMatchResultPhotos/);
});

test("rating memakai batch transaksi dan mengabaikan baris yang dibatalkan", async () => {
  const rating = await read("src/lib/services/rating-service.ts");
  assert.match(rating, /apply_match_rating_changes/);
  assert.match(rating, /\.is\("reversed_at", null\)/);
  assert.match(rating, /adminResolveMatch/);
  assert.match(rating, /getMatchRatingChanges/);
});

test("migrasi 00061 menyediakan pembalikan rating dan keputusan admin", async () => {
  const sql = await read("supabase/migrations/00061_phase4_admin_review.sql");
  assert.match(sql, /ADD COLUMN IF NOT EXISTS reversed_at/);
  assert.match(sql, /ux_rating_history_match_user_active/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.apply_match_rating_changes/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_reverse_match_ratings/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.admin_resolve_match/);
  assert.match(sql, /p_action NOT IN \('confirm', 'void', 'change_winner'\)/);
  assert.match(sql, /challenge_expired/);
});

test("antrean sengketa admin dan API keputusan terpasang", async () => {
  const page = await read("src/app/admin/sengketa/page.tsx");
  const client = await read("src/app/admin/sengketa/AdminReviewClient.tsx");
  const route = await read("src/app/api/admin/matches/[id]/resolve/route.ts");
  const layout = await read("src/app/admin/layout.tsx");

  assert.match(page, /requirePageRole\("admin", "\/admin\/sengketa"\)/);
  assert.match(page, /getAdminReviewQueue/);
  assert.match(client, /Ganti Pemenang/);
  assert.match(client, /Batalkan \(Void\)/);
  assert.match(route, /requireApiRole\("admin"\)/);
  assert.match(route, /adminResolveMatch/);
  assert.match(layout, /\/admin\/sengketa/);
});

test("detail pertandingan menampilkan perubahan MPR per pemain", async () => {
  const page = await read("src/app/matches/[id]/page.tsx");
  const client = await read("src/components/matches/match-detail-client.tsx");
  assert.match(page, /getMatchRatingChanges/);
  assert.match(client, /ratingChanges/);
  assert.match(client, /Perubahan MPR/);
});
