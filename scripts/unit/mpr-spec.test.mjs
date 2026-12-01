import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  MPR_ALGORITHM_VERSION,
  MPR_CATEGORIES,
  MPR_DIFF_SCALE,
  MPR_INITIAL_RATINGS,
  MPR_K_FACTOR,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_STARTING_RATING,
} from "../../src/lib/rating/mpr-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("MPR v4 memakai skala 0–4.999, K=130, pembagi 1.000", () => {
  assert.equal(MPR_MIN_RATING, 0);
  assert.equal(MPR_MAX_RATING, 4999);
  assert.equal(MPR_K_FACTOR, 130);
  assert.equal(MPR_DIFF_SCALE, 1000);
  assert.equal(MPR_STARTING_RATING, 1500);
  assert.equal(MPR_ALGORITHM_VERSION, 4);
  assert.equal(MPR_CATEGORIES.length, 5);
  assert.deepEqual(Object.keys(MPR_INITIAL_RATINGS), [
    "novice",
    "beginner",
    "intermediate",
    "upper-intermediate",
    "advanced",
  ]);
});

test("/matches menampilkan aktivitas pertandingan untuk semua pemain", async () => {
  const page = await read("src/app/matches/page.tsx");
  const service = await read("src/lib/services/match-activity-service.ts");

  // Halaman memuat feed aktivitas di samping daftar open match.
  assert.match(page, /getRecentMatchActivity\(/);
  assert.match(page, /MatchActivityEntry/);
  // Feed menampilkan pemain kedua tim beserta skor akhir.
  assert.match(service, /teams: \[MatchActivityTeam, MatchActivityTeam\]/);
  assert.match(service, /players: MatchActivityPlayer\[\]/);
  assert.match(service, /score: number \| null/);
  // Hanya pertandingan selesai yang tampil: skor pending tidak bocor.
  assert.match(service, /\.eq\("status", "confirmed"\)/);
});

test("mesin rating memakai Elo dan tidak lagi memakai performa game", async () => {
  const engine = await read("src/lib/rating/rating-engine.ts");
  assert.match(engine, /evaluateMatchForMpr/);
  assert.match(engine, /recalculateFromHistory/);
  assert.match(engine, /MPR_K_FACTOR/);
  assert.match(engine, /mprRatingDelta/);
  assert.doesNotMatch(engine, /gamePercentage/);
  assert.doesNotMatch(engine, /matchPerformanceRating/);
  assert.doesNotMatch(engine, /MPR_WINDOW_MATCHES/);
});

test("kalkulator rating ada di menu simulasi admin dan memakai Elo", async () => {
  const client = await read("src/app/admin/simulasi/SimulationClient.tsx");
  const calculator = await read("src/app/admin/simulasi/rating-calculator.tsx");

  assert.match(client, /<RatingCalculator/);
  assert.match(client, /import \{ RatingCalculator \} from "\.\/rating-calculator"/);
  // Kalkulator memakai fungsi produksi, bukan rumus terpisah.
  assert.match(calculator, /mprRatingDelta/);
  assert.match(calculator, /mprExpectedScore/);
  assert.doesNotMatch(calculator, /Modified Elo/);
  assert.doesNotMatch(calculator, /persentase game/i);
});

test("UI tidak lagi menampilkan status keandalan atau jendela 30 laga", async () => {
  const files = [
    "src/app/(protected)/profile/page.tsx",
    "src/app/(protected)/player/page.tsx",
    "src/app/players/[id]/page.tsx",
    "src/app/leaderboard/leaderboard-client.tsx",
    "src/components/players/player-card.tsx",
    "src/app/(auth)/pilih-kategori/page.tsx",
  ];
  for (const file of files) {
    const source = await read(file);
    assert.doesNotMatch(source, /mprReliability/);
    assert.doesNotMatch(source, /isProvisional/);
    assert.doesNotMatch(source, /30 laga/);
    assert.doesNotMatch(source, /Terpercaya/);
  }
});

test("batas 24 peserta turnamen dihapus", async () => {
  const migration = await read("supabase/migrations/00042_league_classes_from_rating.sql");
  const core = await read("src/lib/mysql/competition-registration-core.mjs");
  const leagueCore = await read("src/lib/tournaments/league-core.mjs");

  // Tidak ada lagi penolakan karena kuota.
  assert.doesNotMatch(migration, /max_participants, 24\)/);
  assert.doesNotMatch(migration, /Kuota kategori ini sudah penuh/);
  assert.doesNotMatch(core, /Kuota kategori ini sudah penuh/);
  // Kuota tetap diekspor sebagai null agar impor lama tidak rusak.
  assert.match(leagueCore, /export const LEAGUE_QUOTA = null/);
});