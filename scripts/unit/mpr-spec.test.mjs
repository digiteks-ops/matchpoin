import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  MPR_ANCHOR_WEIGHTS,
  MPR_CALIBRATION_MATCHES,
  MPR_DIFF_SCALE,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_RELIABLE_MATCHES,
  MPR_STARTING_RATING,
  MPR_WINDOW_MATCHES,
  MPR_WINDOW_MONTHS,
  mprCalibrationRemaining,
  mprIsCalibrating,
  mprReliabilityLabel,
} from "../../src/lib/rating/mpr-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("MPR v3 memakai skala 1.000–16.500", () => {
  assert.equal(MPR_MIN_RATING, 1000);
  assert.equal(MPR_MAX_RATING, 16500);
  assert.equal(MPR_DIFF_SCALE, 4000);
  assert.equal(MPR_STARTING_RATING, 3000);
});

test("status keandalan dan istilah kalibrasi", () => {
  assert.equal(MPR_RELIABLE_MATCHES, 3);
  assert.equal(MPR_CALIBRATION_MATCHES, 3);
  assert.equal(mprIsCalibrating(0), true);
  assert.equal(mprIsCalibrating(2), true);
  assert.equal(mprIsCalibrating(3), false);
  assert.equal(mprCalibrationRemaining(0), 3);
  assert.equal(mprCalibrationRemaining(2), 1);
  assert.equal(mprCalibrationRemaining(3), 0);
  assert.equal(mprReliabilityLabel(0), "Estimasi");
  assert.equal(mprReliabilityLabel(1), "Sementara");
  assert.equal(mprReliabilityLabel(3), "Terpercaya");
});

test("jangkar kalibrasi dan jendela penilaian", () => {
  assert.deepEqual(MPR_ANCHOR_WEIGHTS, { 1: 0.8, 2: 0.4 });
  assert.equal(MPR_WINDOW_MATCHES, 30);
  assert.equal(MPR_WINDOW_MONTHS, 12);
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

test("mesin rating tidak lagi memakai Elo/K-factor", async () => {
  const engine = await read("src/lib/rating/rating-engine.ts");
  assert.match(engine, /evaluateMatchForMpr/);
  assert.match(engine, /recalculateFromHistory/);
  assert.doesNotMatch(engine, /MPR_K_FACTOR/);
  assert.doesNotMatch(engine, /mprKFactor/);
});

test("kalkulator rating ada di menu simulasi admin dan memakai rumus v3", async () => {
  const client = await read("src/app/admin/simulasi/SimulationClient.tsx");
  const calculator = await read("src/app/admin/simulasi/rating-calculator.tsx");

  assert.match(client, /<RatingCalculator/);
  assert.match(client, /import \{ RatingCalculator \} from "\.\/rating-calculator"/);
  // Kalkulator memakai fungsi produksi, bukan rumus terpisah.
  assert.match(calculator, /calculateMatchRatings/);
  assert.match(calculator, /MPR laga/);
  assert.doesNotMatch(calculator, /Modified Elo/);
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
