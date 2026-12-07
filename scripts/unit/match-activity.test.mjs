import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { MPR_DIFF_SCALE, MPR_K_FACTOR, MPR_MAX_RATING, MPR_MIN_RATING } from "../../src/lib/rating/mpr-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const service = await read("src/lib/services/match-activity-service.ts");
const matchesPage = await read("src/app/matches/page.tsx");
const leaderboardPage = await read("src/app/leaderboard/leaderboard-client.tsx");
const playerCard = await read("src/components/players/player-card.tsx");

test("/matches menampilkan aktivitas pertandingan terbaru untuk semua pemain", () => {
  assert.match(matchesPage, /getRecentMatchActivity/);
  assert.match(matchesPage, /Aktivitas Pertandingan Terbaru/);
  // Bagian ini terbuka tanpa login: tidak ada gerbang sesi di sekitarnya, dan
  // salinan kosongnya menegaskan aktivitas baru muncul setelah hasil dikonfirmasi.
  assert.match(matchesPage, /Aktivitas akan muncul di sini setelah hasil/);
  // Pemain dan hasil ikut ditampilkan pada grid yang sama untuk host & lawan.
  assert.match(matchesPage, /ActivityScoreLine/);
  assert.match(matchesPage, /grid-cols-\[2\.5rem_minmax\(0,1fr\)_2rem\]/);
  assert.match(matchesPage, /entry\.teams/);
});

test("aktivitas hanya memakai pertandingan selesai dan data publik", () => {
  // Hasil yang masih pending tidak boleh bocor ke halaman publik.
  assert.match(service, /\.eq\("status", "confirmed"\)/);
  assert.match(service, /match_results/);
  assert.match(service, /match_participants/);
  assert.match(service, /public_players/);
  assert.match(service, /export async function getRecentMatchActivity/);
  // Pending/invited/rejected bukan pemain yang bertanding.
  assert.match(service, /status !== "pending" && status !== "invited" && status !== "rejected"/);
});

test("hasil pertandingan menandai pemenang dan skor kedua tim", () => {
  assert.match(service, /isWinner: winnerTeam === 1/);
  assert.match(service, /isWinner: winnerTeam === 2/);
  assert.match(service, /score: result\?\.team1_score/);
  assert.match(service, /score: result\?\.team2_score/);
});

test("UI tidak lagi menampilkan status keandalan MPR", () => {
  assert.doesNotMatch(leaderboardPage, /mprIsCalibrating/);
  assert.doesNotMatch(leaderboardPage, /Sementara/);
  assert.doesNotMatch(leaderboardPage, /Terpercaya/);
  assert.doesNotMatch(playerCard, /player\.isProvisional/);
  assert.doesNotMatch(playerCard, /MPR Sementara/);
});

test("skala Elo MPR v4: K=130, pembagi 1.000, rentang 0–4.999", () => {
  assert.equal(MPR_K_FACTOR, 130);
  assert.equal(MPR_DIFF_SCALE, 1000);
  assert.equal(MPR_MIN_RATING, 0);
  assert.equal(MPR_MAX_RATING, 4999);
});