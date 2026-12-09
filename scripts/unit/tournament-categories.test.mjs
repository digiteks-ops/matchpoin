import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  LEAGUE_CATEGORIES,
  LEAGUE_CLASSES,
  LEAGUE_ELIGIBILITY_STATEMENT,
  LEAGUE_INTERMEDIATE_MIN_RATING,
  LEAGUE_MAIN_EVENT_SLOTS,
  LEAGUE_QUOTA,
  leagueCategory,
  leagueClassLabel,
  leagueClassOfRating,
  leagueEligibilityStatement,
  leagueTeamRating,
} from "../../src/lib/tournaments/league-core.mjs";
import { MPR_CATEGORIES } from "../../src/lib/rating/mpr-core.mjs";
import {
  evaluateLeagueRegistration,
  inferCategory,
} from "../../src/lib/mysql/competition-registration-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const migration = await read("supabase/migrations/00045_remove_mixed_doubles_league.sql");
const registerRoute = await read("src/app/api/tournaments/register/route.ts");
const tournamentsPage = await read("src/app/tournament/page.tsx");
const leaguePage = await read("src/app/tournament/daftar/page.tsx");
const qualificationCore = await read("src/lib/tournaments/qualification-core.mjs");
const standingsService = await read("src/lib/supabase/competition-service.ts");

const USER = "11111111-1111-4111-8111-111111111111";
const PARTNER = "22222222-2222-4222-8222-222222222222";

const league = (category) => ({
  name: "Liga Tennis Season 1 Makassar",
  category,
  status: "registration_open",
  max_participants: 24,
  registration_deadline: "2026-12-31",
});

const evaluate = (category, overrides = {}) =>
  evaluateLeagueRegistration({
    tournament: league(category),
    userId: USER,
    partnerUserId: category.includes("_doubles") ? PARTNER : null,
    registeredUserIds: [],
    entryCount: 0,
    userGender: "male",
    partnerGender: "female",
    today: "2026-11-19",
    ...overrides,
  });

test("kategori turnamen tepat tiga: Single Man, Double Man, Double Woman", () => {
  assert.deepEqual(
    LEAGUE_CATEGORIES.map((entry) => entry.label),
    ["Single Man", "Double Man", "Double Woman"]
  );
  assert.deepEqual(
    LEAGUE_CATEGORIES.map((entry) => entry.id),
    ["mens_singles", "mens_doubles", "womens_doubles"]
  );

  // Kategori lama (level, tunggal putri, dan Double Mix) sudah tidak ada.
  assert.equal(leagueCategory("womens_doubles_intermediate"), null);
  assert.equal(LEAGUE_CATEGORIES.some((entry) => entry.id === "womens_singles"), false);
  assert.equal(leagueCategory("womens_singles"), null);
  assert.equal(leagueCategory("mixed_doubles"), null);
});

test("setiap kategori punya aturan gender dan status ganda yang jelas", () => {
  const byId = new Map(LEAGUE_CATEGORIES.map((entry) => [entry.id, entry]));
  assert.equal(byId.get("mens_singles").doubles, false);
  assert.equal(byId.get("mens_singles").genderRule, "male");
  assert.equal(byId.get("mens_doubles").doubles, true);
  assert.equal(byId.get("womens_doubles").genderRule, "female");
  assert.equal(byId.has("mixed_doubles"), false);
});

test("tanpa batas kuota; 8 besar setiap kategori lolos ke Main Event", () => {
  // Kuota peserta dihapus: null menandakan "tanpa batas".
  assert.equal(LEAGUE_QUOTA, null);
  assert.equal(LEAGUE_MAIN_EVENT_SLOTS, 8);
});

test("pendaftaran tidak lagi membutuhkan pilihan level", () => {
  for (const category of LEAGUE_CATEGORIES.map((entry) => entry.id)) {
    assert.equal(evaluate(category).ok, true, category);
  }

  // Nilai playingExperience lama diabaikan, bukan ditolak.
  assert.equal(evaluate("mens_singles", { playingExperience: "intermediate" }).ok, true);
  assert.equal(evaluate("mens_doubles", { playingExperience: "beginner" }).ok, true);
});

test("kelas liga dibentuk dari MPR: beginner < 3000, intermediate >= 3000", () => {
  assert.deepEqual(LEAGUE_CLASSES, ["beginner", "intermediate"]);
  assert.equal(
    LEAGUE_INTERMEDIATE_MIN_RATING,
    MPR_CATEGORIES.find((category) => category.key === "intermediate").minRating
  );
  assert.equal(LEAGUE_INTERMEDIATE_MIN_RATING, 3000);

  assert.equal(leagueClassOfRating(0), "beginner");
  assert.equal(leagueClassOfRating(1000), "beginner");
  assert.equal(leagueClassOfRating(2999), "beginner");
  assert.equal(leagueClassOfRating(3000), "intermediate");
  assert.equal(leagueClassOfRating(4999), "intermediate");
  assert.equal(leagueClassLabel(3750), "Intermediate");
  // Nilai kosong/rusak tidak menyembunyikan peserta.
  assert.equal(leagueClassOfRating(null), "beginner");
  assert.equal(leagueClassOfRating(Number.NaN), "beginner");
});

test("MPR tim ganda memakai rata-rata kedua pemain", () => {
  assert.equal(leagueTeamRating([1000]), 1000);
  assert.equal(leagueTeamRating([1000, 1200]), 1100);
  assert.equal(leagueTeamRating([900, 1100, 1300]), 1100);
  assert.equal(leagueTeamRating([]), null);
  assert.equal(leagueTeamRating([null, undefined]), null);
  // Satu pemain tanpa rating tidak membuat tim kehilangan kelas.
  assert.equal(leagueTeamRating([1400, null]), 1400);
});

test("setiap kategori tetap mensyaratkan pernyataan PORDA/PORPROV/PON", () => {
  assert.match(LEAGUE_ELIGIBILITY_STATEMENT, /PORDA, PORPROV, atau PON/);
  assert.equal(leagueEligibilityStatement(), LEAGUE_ELIGIBILITY_STATEMENT);
  assert.deepEqual(evaluate("mens_singles", { eligibilityConfirmed: false }), {
    ok: false,
    message: "Konfirmasi bahwa Anda belum pernah mengikuti PORDA, PORPROV, atau PON.",
  });
});

test("inferensi kategori tidak lagi menghasilkan kategori level", () => {
  assert.equal(inferCategory("Double Woman"), "womens_doubles");
  assert.equal(inferCategory("Double Woman Beginner–Intermediate"), "womens_doubles");
  assert.equal(inferCategory("Double Man"), "mens_doubles");
  assert.equal(inferCategory("Single Man"), "mens_singles");
  assert.equal(inferCategory("Double Mix"), "mixed_doubles");
});

test("migrasi 00045 memakai tiga kategori dan tidak memvalidasi level", () => {
  for (const category of ["mens_singles", "mens_doubles", "womens_doubles"]) {
    assert.match(migration, new RegExp(`''${category}''`), category);
  }
  // Double Mix dihapus dari liga, bukan dibiarkan aktif.
  assert.doesNotMatch(migration, /''mixed_doubles''/);
  assert.match(migration, /removed_category/);
  assert.match(migration, /is_league = false/);
  // Regresi 23514: baris lama dengan kategori terhapus harus dikosongkan
  // SEBELUM constraint tiga kategori dipasang.
  assert.match(migration, /category = NULL/);
  assert.match(migration, /ALTER COLUMN category DROP NOT NULL/);
  assert.ok(
    migration.indexOf("category = NULL") <
      migration.indexOf("ADD CONSTRAINT tournaments_category_check"),
    "category harus dikosongkan sebelum constraint dipasang"
  );
  // Regresi 22P02: `status` adalah enum, jadi jangan membandingkan dengan
  // literal yang belum tentu ada di enum (mis. 'active').
  assert.doesNotMatch(migration, /status IN \([^)]*'active'/);
  assert.match(migration, /status = 'cancelled'/);
  // Tidak ada lagi penolakan berdasarkan level.
  assert.doesNotMatch(migration, /Kategori ini khusus beginner/);
  assert.doesNotMatch(migration, /v_experience NOT IN/);
  // Parameter lama dipertahankan agar signature RPC tidak berubah.
  assert.match(migration, /p_playing_experience TEXT DEFAULT NULL/);
  assert.match(migration, /now\(\), NULL, TRUE\)/);
});

test("route pendaftaran tidak mengirim level dan mengirim pernyataan eligibility", () => {
  assert.doesNotMatch(registerRoute, /playingExperience,/);
  assert.match(registerRoute, /p_playing_experience: null/);
  assert.match(registerRoute, /p_eligibility_confirmed: eligibilityConfirmed/);
});

test("form pendaftaran tidak lagi menampilkan pilihan level", () => {
  for (const [name, source] of [
    ["/tournament", tournamentsPage],
    ["/tournament/daftar", leaguePage],
  ]) {
    assert.doesNotMatch(source, /Pengalaman Bermain/, name);
    assert.doesNotMatch(source, /TOURNAMENT_LEVEL_LABELS/, name);
    assert.doesNotMatch(source, /leagueAllowedLevels/, name);
  }
});

test("klasemen memakai 8 besar Beginner + 8 besar Intermediate per kategori", () => {
  assert.match(qualificationCore, /export function qualificationClassOfRating/);
  assert.match(qualificationCore, /export function selectQualificationSlots/);
  assert.match(qualificationCore, /export const QUALIFICATION_SLOTS = 8/);
  assert.match(qualificationCore, /export function buildGlobalStandings/);
  // Kelas dibentuk dari MPR lewat ratingTierOf, lalu dipetakan ke 3 kelas.
  assert.match(qualificationCore, /import \{ ratingTierOf \} from "\.\.\/rating\/rating-tier-core\.mjs"/);
  assert.match(qualificationCore, /tier === "novice" \|\| tier === "beginner"/);
  assert.match(qualificationCore, /tier === "intermediate" \|\| tier === "upper-intermediate"/);
  // Slot hanya diambil untuk beginner + intermediate; advanced tidak memperebutkan slot.
  assert.match(qualificationCore, /const byClass = new Map\(\[\s*\n\s*\["beginner", \[\]\],\s*\n\s*\["intermediate", \[\]\],\s*\n\s*\]\)/);
  // Filter kategori tunggal/ganda sudah diganti filter kelas.
  assert.doesNotMatch(qualificationCore, /LEAGUE_CATEGORIES/);
});

test("klasemen menghitung MPR tim (rata-rata) dan kelas dari rating", () => {
  assert.match(standingsService, /leagueClassOfRating\(row\.rating\)/);
  assert.match(standingsService, /buildGlobalStandings\(/);
  // Klasemen bersifat global: tidak lagi memfilter community_id.
  assert.doesNotMatch(standingsService, /\.not\("community_id", "is", null\)/);
});

test("tidak ada lagi salinan yang menyebut level liga beginner–intermediate", async () => {
  const files = [
    "src/lib/tournaments/league-core.mjs",
    "src/lib/mysql/competition-registration-core.mjs",
    "src/lib/matches/constants.ts",
    "src/lib/services/match-history-service.ts",
    "src/app/tournament/page.tsx",
    "src/app/tournament/daftar/page.tsx",
  ];
  for (const file of files) {
    const source = await read(file);
    assert.doesNotMatch(source, /\b[Pp]emula\b/, `${file} masih memakai "pemula"`);
    assert.doesNotMatch(source, /\b[Mm]enengah\b/, `${file} masih memakai "menengah"`);
  }
});
