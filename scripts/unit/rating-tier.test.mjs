import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  RATING_TIER_OPTIONS,
  RATING_TIER_RANGES,
  matchesRatingTier,
  ratingTierLabel,
  ratingTierOf,
} from "../../src/lib/rating/rating-tier-core.mjs";
import { MPR_CATEGORIES, MPR_STARTING_RATING } from "../../src/lib/rating/mpr-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("batas lima tingkat MPR: 0–1.999, 2.000–2.999, 3.000–3.499, 3.500–3.999, 4.000–4.999", () => {
  const cases = [
    [0, "novice"],
    [1999, "novice"],
    [2000, "beginner"],
    [2999, "beginner"],
    [3000, "intermediate"],
    [3499, "intermediate"],
    [3500, "upper-intermediate"],
    [3999, "upper-intermediate"],
    [4000, "advanced"],
    [4999, "advanced"],
  ];
  for (const [rating, expected] of cases) {
    assert.equal(ratingTierOf(rating), expected, `${rating}`);
    assert.equal(matchesRatingTier(expected, rating), true, `${rating}`);
  }
});

test("label kategori dan rentang dari satu sumber", () => {
  assert.equal(ratingTierLabel(1500), "Novice");
  assert.equal(ratingTierLabel(2500), "Beginner");
  assert.equal(ratingTierLabel(3250), "Intermediate");
  assert.equal(ratingTierLabel(3750), "Upper Intermediate");
  assert.equal(ratingTierLabel(4250), "Advanced");

  assert.deepEqual(
    MPR_CATEGORIES.map((category) => category.key),
    RATING_TIER_OPTIONS.slice(1).map((option) => option.value)
  );
  assert.equal(RATING_TIER_RANGES.novice, "0 – 1.999");
  assert.equal(RATING_TIER_RANGES.beginner, "2.000 – 2.999");
  assert.equal(RATING_TIER_RANGES.intermediate, "3.000 – 3.499");
  assert.equal(RATING_TIER_RANGES["upper-intermediate"], "3.500 – 3.999");
  assert.equal(RATING_TIER_RANGES.advanced, "4.000 – 4.999");
});

test("filter tingkat mengecualikan tingkat lain", () => {
  assert.equal(matchesRatingTier("novice", 1999), true);
  assert.equal(matchesRatingTier("novice", 2000), false);
  assert.equal(matchesRatingTier("beginner", 1999), false);
  assert.equal(matchesRatingTier("beginner", 2000), true);
  assert.equal(matchesRatingTier("beginner", 3000), false);
  assert.equal(matchesRatingTier("intermediate", 3000), true);
  assert.equal(matchesRatingTier("intermediate", 3500), false);
  assert.equal(matchesRatingTier("upper-intermediate", 3500), true);
  assert.equal(matchesRatingTier("upper-intermediate", 4000), false);
  assert.equal(matchesRatingTier("advanced", 3999), false);
  assert.equal(matchesRatingTier("advanced", 4000), true);
  // "all" berarti tanpa filter.
  for (const rating of [0, 2000, 3000, 3500, 4000, 4999]) {
    assert.equal(matchesRatingTier("all", rating), true, String(rating));
    assert.equal(matchesRatingTier("", rating), true, String(rating));
  }
});

test("rating rusak dianggap Novice dan tidak menyembunyikan pemain", () => {
  assert.equal(ratingTierOf(null), "novice");
  assert.equal(ratingTierOf(undefined), "novice");
  assert.equal(ratingTierOf(Number.NaN), "novice");
  assert.equal(ratingTierOf("3500"), "upper-intermediate");
  assert.equal(ratingTierLabel(3750), "Upper Intermediate");
});

test("pemain baru default (1.500) mulai di Novice", () => {
  assert.equal(MPR_STARTING_RATING, 1500);
  assert.equal(ratingTierOf(MPR_STARTING_RATING), "novice");
  assert.equal(ratingTierLabel(MPR_STARTING_RATING), "Novice");
});

test("opsi filter menampilkan Semua Level plus lima tingkat", () => {
  assert.deepEqual(
    RATING_TIER_OPTIONS.map((option) => option.value),
    [
      "all",
      "novice",
      "beginner",
      "intermediate",
      "upper-intermediate",
      "advanced",
    ]
  );
  assert.equal(RATING_TIER_OPTIONS[0].label, "Semua Level");
});

test("setiap permukaan filter menawarkan kelima tingkat", async () => {
  // /players: filter memakai rating, bukan level pendaftaran. Rentangnya
  // diterapkan server-side supaya paginasi menghitung seluruh dataset.
  const players = await read("src/app/players/players-client.tsx");
  assert.match(players, /RATING_TIER_OPTIONS\.map/);
  assert.match(players, /level: level !== "all" \? level : undefined/);
  const playerService = await read("src/lib/supabase/public-player-service.ts");
  assert.match(playerService, /query\.gte\("current_rating", tier\.min\)/);

  // Form buat pertandingan.
  const createForm = await read("src/components/matches/create-match-form.tsx");
  assert.match(createForm, /RATING_TIER_OPTIONS\.map/);

  // Leaderboard utama. Filter diturunkan dari RATING_TIERS (lima kategori MPR),
  // dan status "all" dicapai dengan klik ulang filter yang sedang aktif.
  const leaderboard = await read("src/app/leaderboard/leaderboard-client.tsx");
  assert.match(leaderboard, /const LEVEL_FILTERS = RATING_TIERS\.map/);
  assert.match(leaderboard, /LEVEL_FILTERS\.map\(\(option\) =>/);
  assert.match(leaderboard, /params\.set\("level", selectedLevel\)/);
  // Filter kelas tetap tampil walaupun kelas terpilih belum punya pemain.
  assert.match(leaderboard, /const levelFilterBar = \(/);
  assert.match(leaderboard, /rows\.length === 0[\s\S]{0,220}\{levelFilterBar\}/);

  // Leaderboard liga memakai KELAS KUALIFIKASI (Beginner/Intermediate/Advanced)
  // dari MPR, bukan enam tingkat MPR terpisah.
  const qualification = await read("src/lib/tournaments/qualification-core.mjs");
  assert.match(qualification, /export function qualificationClassOfRating\(rating\)/);
  assert.match(qualification, /return "advanced"/);

  // Beranda memakai rentang yang sama.
  const home = await read("src/app/page.tsx");
  assert.match(home, /RATING_TIERS/);
});