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

test("batas tingkat MPR: 1.000–3.999, 4.000–7.999, 8.000–13.999, 14.000+", () => {
  const cases = [
    [1000, "beginner"],
    [3000, "beginner"],
    [3999, "beginner"],
    [4000, "intermediate"],
    [7999, "intermediate"],
    [8000, "advanced"],
    [13999, "advanced"],
    [14000, "expert"],
    [16500, "expert"],
  ];
  for (const [rating, expected] of cases) {
    assert.equal(ratingTierOf(rating), expected, `${rating}`);
    assert.equal(matchesRatingTier(expected, rating), true, `${rating}`);
  }
});

test("label kategori Bahasa Indonesia dan rentang dari satu sumber", () => {
  assert.equal(ratingTierLabel(1500), "Pemula");
  assert.equal(ratingTierLabel(4000), "Menengah");
  assert.equal(ratingTierLabel(8000), "Mahir");
  assert.equal(ratingTierLabel(14000), "Elite");

  assert.deepEqual(
    MPR_CATEGORIES.map((category) => category.key),
    RATING_TIER_OPTIONS.slice(1).map((option) => option.value)
  );
  assert.equal(RATING_TIER_RANGES.beginner, "1.000 – 4.000");
  assert.equal(RATING_TIER_RANGES.intermediate, "4.000 – 8.000");
  assert.equal(RATING_TIER_RANGES.advanced, "8.000 – 14.000");
  assert.equal(RATING_TIER_RANGES.expert, "14.000 – 16.500");
});

test("filter tingkat mengecualikan tingkat lain", () => {
  assert.equal(matchesRatingTier("beginner", 3999), true);
  assert.equal(matchesRatingTier("beginner", 4000), false);
  assert.equal(matchesRatingTier("intermediate", 3999), false);
  assert.equal(matchesRatingTier("intermediate", 8000), false);
  assert.equal(matchesRatingTier("advanced", 7999), false);
  assert.equal(matchesRatingTier("advanced", 14000), false);
  assert.equal(matchesRatingTier("expert", 13999), false);
  assert.equal(matchesRatingTier("expert", 14000), true);
  // "all" berarti tanpa filter.
  for (const rating of [1000, 3999, 4000, 8000, 16500]) {
    assert.equal(matchesRatingTier("all", rating), true, String(rating));
    assert.equal(matchesRatingTier("", rating), true, String(rating));
  }
});

test("rating rusak dianggap Pemula dan tidak menyembunyikan pemain", () => {
  assert.equal(ratingTierOf(null), "beginner");
  assert.equal(ratingTierOf(undefined), "beginner");
  assert.equal(ratingTierOf(Number.NaN), "beginner");
  assert.equal(ratingTierOf("4000"), "intermediate");
  assert.equal(ratingTierLabel(8000), "Mahir");
});

test("pemain baru default (3.000) mulai di Pemula", () => {
  assert.equal(MPR_STARTING_RATING, 3000);
  assert.equal(ratingTierOf(MPR_STARTING_RATING), "beginner");
  assert.equal(ratingTierLabel(MPR_STARTING_RATING), "Pemula");
});

test("opsi filter menampilkan Semua Level plus empat tingkat", () => {
  assert.deepEqual(
    RATING_TIER_OPTIONS.map((option) => option.value),
    ["all", "beginner", "intermediate", "advanced", "expert"]
  );
  assert.equal(RATING_TIER_OPTIONS[0].label, "Semua Level");
});

test("setiap permukaan filter menawarkan keempat tingkat", async () => {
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
  // dari MPR, bukan empat tingkat MPR terpisah.
  const tournament = await read(
    "src/components/tournaments/league-qualification-leaderboard.tsx"
  );
  assert.match(tournament, /qualificationClassOfRating\(row\.rating\)/);
  assert.match(tournament, /"advanced"/);

  // Beranda memakai rentang yang sama.
  const home = await read("src/app/page.tsx");
  assert.match(home, /RATING_TIER_RANGES/);
});
