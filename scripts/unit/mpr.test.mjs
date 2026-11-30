import test from "node:test";
import assert from "node:assert/strict";
import {
  MPR_ANCHOR_WEIGHTS,
  MPR_CATEGORIES,
  MPR_DEFAULT_RATING,
  MPR_DIFF_SCALE,
  MPR_GAP_EXCLUSION,
  MPR_INITIAL_RATINGS,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_RELIABLE_MATCHES,
  MPR_STARTING_RATING,
  MPR_WINDOW_MATCHES,
  calculateMatchRatings,
  gamePercentage,
  matchPerformanceRating,
  mprCategory,
  mprCategoryLabel,
  mprClampRating,
  mprInitialRating,
  mprOpponentReliabilityWeight,
  mprReliability,
  mprReliabilityLabel,
  normalizeMatchGames,
  recalculatePlayerMpr,
  recencyWeightFor,
  validateMatchForMpr,
} from "../../src/lib/rating/mpr-core.mjs";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-06-01T00:00:00.000Z");
const daysAgo = (days) => now - days * DAY;

test("skala MPR v3: integer 1.000–16.500 dan pembagi 4.000", () => {
  assert.equal(MPR_MIN_RATING, 1000);
  assert.equal(MPR_MAX_RATING, 16500);
  assert.equal(MPR_DIFF_SCALE, 4000);
  assert.equal(mprClampRating(500), 1000);
  assert.equal(mprClampRating(20000), 16500);
  assert.equal(mprClampRating(3499.6), 3500);
  assert.equal(mprClampRating(null), 1000);
});

test("kategori: Novice, Beginner, Intermediate, Strong Club, Advanced", () => {
  assert.deepEqual(
    MPR_CATEGORIES.map((category) => [category.label, category.minRating, category.maxRating]),
    [
      ["Pemula Baru (Novice)", 1000, 1999],
      ["Pemula / Rekreasi (Beginner)", 2000, 3999],
      ["Menengah (Intermediate)", 4000, 5999],
      ["Menengah Atas (Strong Club)", 6000, 7999],
      ["Mahir (Advanced)", 8000, 16500],
    ]
  );

  assert.equal(mprCategory(1000), "novice");
  assert.equal(mprCategory(1999), "novice");
  assert.equal(mprCategory(2000), "beginner");
  assert.equal(mprCategory(3999), "beginner");
  assert.equal(mprCategory(4000), "intermediate");
  assert.equal(mprCategory(5999), "intermediate");
  assert.equal(mprCategory(6000), "strong-club");
  assert.equal(mprCategory(7999), "strong-club");
  assert.equal(mprCategory(8000), "advanced");
  assert.equal(mprCategory(16500), "advanced");
  assert.equal(mprCategoryLabel(8000), "Mahir (Advanced)");
});

test("rating awal sesuai level, default 3.000", () => {
  assert.equal(MPR_DEFAULT_RATING, 3000);
  assert.equal(MPR_STARTING_RATING, 3000);
  assert.deepEqual(
    {
      newbie: mprInitialRating("newbie"),
      beginner: mprInitialRating("beginner"),
      intermediate: mprInitialRating("intermediate"),
      advanced: mprInitialRating("advanced"),
      competitive: mprInitialRating("competitive"),
      unknown: mprInitialRating("something-else"),
    },
    {
      newbie: 1500,
      beginner: 2500,
      intermediate: 3500,
      advanced: 4500,
      competitive: 5500,
      unknown: 3000,
    }
  );
  assert.equal(MPR_INITIAL_RATINGS.expert, 5500);
});

test("status keandalan: Estimasi / Sementara / Terpercaya", () => {
  assert.equal(MPR_RELIABLE_MATCHES, 3);
  assert.equal(mprReliability(0), "ESTIMATED");
  assert.equal(mprReliability(1), "PROVISIONAL");
  assert.equal(mprReliability(2), "PROVISIONAL");
  assert.equal(mprReliability(3), "RELIABLE");
  assert.equal(mprReliabilityLabel(0), "Estimasi");
  assert.equal(mprReliabilityLabel(2), "Sementara");
  assert.equal(mprReliabilityLabel(3), "Terpercaya");
  // Nilai rusak tidak boleh dianggap Terpercaya.
  assert.equal(mprReliability(null), "ESTIMATED");
  assert.equal(mprReliability(Number.NaN), "ESTIMATED");
});

test("bobot keandalan lawan: 1.0 hanya bila semua lawan Terpercaya", () => {
  assert.equal(mprOpponentReliabilityWeight([3]), 1);
  assert.equal(mprOpponentReliabilityWeight([3, 5]), 1);
  assert.equal(mprOpponentReliabilityWeight([2]), 0.5);
  assert.equal(mprOpponentReliabilityWeight([3, 1]), 0.5);
  assert.equal(mprOpponentReliabilityWeight([]), 0.5);
});

test("MPR laga = MPR lawan + (persentase game − 0,5) × 4.000", () => {
  assert.equal(gamePercentage(6, 10), 0.6);
  assert.equal(gamePercentage(0, 0), null);
  assert.equal(matchPerformanceRating(3000, 0.5), 3000);
  assert.equal(matchPerformanceRating(3000, 0.6), 3400);
  assert.equal(matchPerformanceRating(3000, 0.4), 2600);
  assert.equal(matchPerformanceRating(12000, 0.75), 13000);
});

test("multi-set dan Super Tiebreak dinormalisasi ke game", () => {
  assert.deepEqual(normalizeMatchGames({ team1Score: 6, team2Score: 4 }), {
    team1Games: 6,
    team2Games: 4,
  });
  // Super Tiebreak 10–8 dihitung SATU game untuk sisi pemenang, bukan 10.
  assert.deepEqual(
    normalizeMatchGames({
      sets: [
        { team1: 6, team2: 4 },
        { team1: 6, team2: 7 },
        { team1: 10, team2: 8, superTiebreak: true },
      ],
    }),
    { team1Games: 13, team2Games: 11 }
  );
  // Heuristik: set terakhir 10–8 di multi-set dianggap super tiebreak (1 game),
  // sehingga total game menjadi 10–10 dan persentase game keduanya 0,5.
  // Skor seri tidak bisa dibedakan dari skor tidak lengkap, jadi ditolak.
  assert.equal(
    normalizeMatchGames({
      sets: [
        { team1: 6, team2: 4 },
        { team1: 3, team2: 6 },
        { team1: 10, team2: 8 },
      ],
    }),
    null
  );
  assert.equal(normalizeMatchGames({ team1Score: 5, team2Score: 5 }), null);
  assert.equal(normalizeMatchGames({ team1Score: -1, team2Score: 4 }), null);
  assert.equal(normalizeMatchGames({ sets: [{ team1: 6, team2: 6 }] }), null);
  assert.equal(normalizeMatchGames({ sets: [{ team1: 6.5, team2: 4 }] }), null);
});

test("validasi: WO, retired, dibatalkan, skor tidak valid, game < 4", () => {
  assert.equal(validateMatchForMpr({ isWalkover: true, team1Games: 6, team2Games: 4 }).exclusionReason, "walkover");
  assert.equal(validateMatchForMpr({ isRetired: true, team1Games: 6, team2Games: 4 }).exclusionReason, "retired");
  assert.equal(validateMatchForMpr({ isCancelled: true, team1Games: 6, team2Games: 4 }).exclusionReason, "cancelled");
  assert.equal(validateMatchForMpr({ team1Games: 5, team2Games: 5, winnerSide: 1 }).exclusionReason, "invalid_score");
  assert.equal(validateMatchForMpr({ team1Games: 3, team2Games: 2, winnerSide: 1 }).exclusionReason, "min_games");
  assert.equal(validateMatchForMpr({ team1Games: 4, team2Games: 3, winnerSide: 1 }).counted, true);
});

test("selisih ≥ 2.000: favorit menang dikecualikan, underdog menang upset", () => {
  const favouriteWins = validateMatchForMpr({
    team1Games: 6,
    team2Games: 4,
    side1Rating: 5000,
    side2Rating: 2000,
    winnerSide: 1,
  });
  assert.equal(favouriteWins.counted, false);
  assert.equal(favouriteWins.exclusionReason, "rating_gap");
  assert.equal(MPR_GAP_EXCLUSION, 2000);

  const upset = validateMatchForMpr({
    team1Games: 6,
    team2Games: 4,
    side1Rating: 2000,
    side2Rating: 5000,
    winnerSide: 1,
  });
  assert.equal(upset.counted, true);
  assert.equal(upset.isUpset, true);
});

test("rata-rata tertimbang: jangkar 0,8 / 0,4 lalu hilang", () => {
  const one = recalculatePlayerMpr({
    initialRating: 3000,
    matches: [{ matchDate: now, performanceRating: 4000 }],
    now,
  });
  assert.equal(one.validMatches, 1);
  assert.equal(one.anchorWeight, MPR_ANCHOR_WEIGHTS[1]);
  assert.equal(one.rating, 3200);

  const two = recalculatePlayerMpr({
    initialRating: 3000,
    matches: [
      { matchDate: daysAgo(2), performanceRating: 4000 },
      { matchDate: daysAgo(1), performanceRating: 4000 },
    ],
    now,
  });
  assert.equal(two.validMatches, 2);
  assert.equal(two.anchorWeight, MPR_ANCHOR_WEIGHTS[2]);
  assert.equal(two.rating, 3600);

  const three = recalculatePlayerMpr({
    initialRating: 3000,
    matches: [
      { matchDate: daysAgo(3), performanceRating: 4000 },
      { matchDate: daysAgo(2), performanceRating: 4000 },
      { matchDate: daysAgo(1), performanceRating: 4000 },
    ],
    now,
  });
  assert.equal(three.validMatches, 3);
  assert.equal(three.anchorWeight, 0);
  assert.equal(three.rating, 4000);
});

test("recency linear 1,0 → 2,0 dan laga lebih baru berbobot lebih besar", () => {
  assert.equal(recencyWeightFor(0, 1), 2);
  assert.equal(recencyWeightFor(0, 3), 1);
  assert.equal(recencyWeightFor(1, 3), 1.5);
  assert.equal(recencyWeightFor(2, 3), 2);

  const result = recalculatePlayerMpr({
    initialRating: 3000,
    matches: [
      { matchDate: daysAgo(3), performanceRating: 3000 },
      { matchDate: daysAgo(2), performanceRating: 4000 },
      { matchDate: daysAgo(1), performanceRating: 5000 },
    ],
    now,
  });
  assert.equal(result.rating, 4222);
});

test("jendela 30 laga terbaru dan 12 bulan", () => {
  const matches = Array.from({ length: 35 }, (_, index) => ({
    matchDate: daysAgo(35 - index),
    performanceRating: 3000 + index * 100,
  }));
  const result = recalculatePlayerMpr({ initialRating: 3000, matches, now });
  assert.equal(result.validMatches, MPR_WINDOW_MATCHES);

  const oldOnly = recalculatePlayerMpr({
    initialRating: 3000,
    matches: [{ matchDate: daysAgo(500), performanceRating: 5000 }],
    now,
  });
  assert.equal(oldOnly.validMatches, 0);
  assert.equal(oldOnly.rating, 3000);
});

test("ganda: rekan satu tim mendapat MPR laga sama, rating individu terpisah", () => {
  const calc = calculateMatchRatings({
    side1: {
      players: [
        { userId: "a1", rating: 3000, validMatches: 3 },
        { userId: "a2", rating: 4000, validMatches: 3 },
      ],
      games: 6,
    },
    side2: {
      players: [
        { userId: "b1", rating: 3000, validMatches: 3 },
        { userId: "b2", rating: 4000, validMatches: 3 },
      ],
      games: 4,
    },
    winnerSide: 1,
  });

  assert.equal(calc.side1Rating, 3500);
  assert.equal(calc.side2Rating, 3500);
  assert.equal(calc.side1.performanceRating, 3900);
  assert.equal(calc.side2.performanceRating, 3100);
  // Kedua rekan di sisi yang sama berbagi MPR laga yang sama.
  assert.equal(calc.side1Players[0].rating, 3000);
  assert.equal(calc.side1Players[1].rating, 4000);
});
