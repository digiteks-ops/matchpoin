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

test("batas tingkat MPR: 1.000–2.000, 2.000–4.000, 4.000–6.000, 6.000–8.000, 8.000+", () => {
  const cases = [
    [1000, "novice"],
    [1999, "novice"],
    [2000, "beginner"],
    [3999, "beginner"],
    [4000, "intermediate"],
    [5999, "intermediate"],
    [6000, "strong-club"],
    [7999, "strong-club"],
    [8000, "advanced"],
    [10000, "advanced"],
    [16500, "advanced"],
  ];
  for (const [rating, expected] of cases) {
    assert.equal(ratingTierOf(rating), expected, `${rating}`);
    assert.equal(matchesRatingTier(expected, rating), true, `${rating}`);
  }
});

test("label kategori dan rentang dari satu sumber", () => {
  assert.equal(ratingTierLabel(1500), "Pemula Baru (Novice)");
  assert.equal(ratingTierLabel(3000), "Pemula / Rekreasi (Beginner)");
  assert.equal(ratingTierLabel(4000), "Menengah (Intermediate)");
  assert.equal(ratingTierLabel(6000), "Menengah Atas (Strong Club)");
  assert.equal(ratingTierLabel(9000), "Mahir (Advanced)");

  assert.deepEqual(
    MPR_CATEGORIES.map((category) => category.key),
    RATING_TIER_OPTIONS.slice(1).map((option) => option.value)
  );
  assert.equal(RATING_TIER_RANGES.novice, "1.000 – 2.000");
  assert.equal(RATING_TIER_RANGES.beginner, "2.000 – 4.000");
  assert.equal(RATING_TIER_RANGES.intermediate, "4.000 – 6.000");
  assert.equal(RATING_TIER_RANGES["strong-club"], "6.000 – 8.000");
  assert.equal(RATING_TIER_RANGES.advanced, "8.000 – 10.000");
});

test("filter tingkat mengecualikan tingkat lain", () => {
  assert.equal(matchesRatingTier("novice", 1999), true);
  assert.equal(matchesRatingTier("novice", 2000), false);
  assert.equal(matchesRatingTier("beginner", 1999), false);
  assert.equal(matchesRatingTier("beginner", 2000), true);
  assert.equal(matchesRatingTier("beginner", 4000), false);
  assert.equal(matchesRatingTier("intermediate", 4000), true);
  assert.equal(matchesRatingTier("intermediate", 6000), false);
  assert.equal(matchesRatingTier("strong-club", 5999), false);
  assert.equal(matchesRatingTier("strong-club", 6000), true);
  assert.equal(matchesRatingTier("strong-club", 8000), false);
  assert.equal(matchesRatingTier("advanced", 7999), false);
  assert.equal(matchesRatingTier("advanced", 8000), true);
  // "all" berarti tanpa filter.
  for (const rating of [1000, 2000, 4000, 6000, 8000, 16500]) {
    assert.equal(matchesRatingTier("all", rating), true, String(rating));
    assert.equal(matchesRatingTier("", rating), true, String(rating));
  }
});

test("rating rusak dianggap Novice dan tidak menyembunyikan pemain", () => {
  assert.equal(ratingTierOf(null), "novice");
  assert.equal(ratingTierOf(undefined), "novice");
  assert.equal(ratingTierOf(Number.NaN), "novice");
  assert.equal(ratingTierOf("4000"), "intermediate");
  assert.equal(ratingTierLabel(4000), "Menengah (Intermediate)");
});

test("pemain baru default (3.000) mulai di Beginner", () => {
  assert.equal(MPR_STARTING_RATING, 3000);
  assert.equal(ratingTierOf(MPR_STARTING_RATING), "beginner");
  assert.equal(ratingTierLabel(MPR_STARTING_RATING), "Pemula / Rekreasi (Beginner)");
});

test("opsi filter menampilkan Semua Level plus lima tingkat", () => {
  assert.deepEqual(
    RATING_TIER_OPTIONS.map((option) => option.value),
    ["all", "novice", "beginner", "intermediate", "strong-club", "advanced"]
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

  // Leaderboard utama.
  const leaderboard = await read("src/app/leaderboard/leaderboard-client.tsx");
  assert.match(leaderboard, /RATING_TIER_OPTIONS\.map/);
  assert.match(leaderboard, /params\.set\("level", selectedLevel\)/);

  // Leaderboard liga memakai KELAS KUALIFIKASI (Beginner/Intermediate/Advanced)
  // dari MPR, bukan lima tingkat MPR terpisah.
  const tournament = await read(
    "src/components/tournaments/league-qualification-leaderboard.tsx"
  );
  assert.match(tournament, /qualificationClassOfRating\(row\.rating\)/);
  assert.match(tournament, /"advanced"/);

  // Beranda memakai rentang yang sama.
  const home = await read("src/app/page.tsx");
  assert.match(home, /RATING_TIERS/);
});
