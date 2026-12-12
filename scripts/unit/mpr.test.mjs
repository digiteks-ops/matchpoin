import test from "node:test";
import assert from "node:assert/strict";
import {
  MPR_ALGORITHM_VERSION,
  MPR_CATEGORIES,
  MPR_DEFAULT_INITIAL_RATING,
  MPR_DIFF_SCALE,
  MPR_ENGINE_CONFIG,
  MPR_INITIAL_RATINGS,
  MPR_K_FACTOR,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_PLAYER_LEVELS,
  MPR_STARTING_RATING,
  calculateMatchRatings,
  calculateMprDoubles,
  calculateMprSingles,
  mprApplyDelta,
  mprCategory,
  mprCategoryLabel,
  mprClampRating,
  mprExpectedScore,
  mprInitialRating,
  mprRatingDelta,
  recalculatePlayerMpr,
  validateMatchForMpr,
} from "../../src/lib/rating/mpr-core.mjs";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-06-01T00:00:00.000Z");
const daysAgo = (days) => now - days * DAY;

test("1. rumus Elo: rating sama, pemenang +65 dan kalah -65", () => {
  assert.equal(MPR_K_FACTOR, 130);
  assert.equal(MPR_DIFF_SCALE, 1000);
  assert.equal(MPR_ALGORITHM_VERSION, 4);
  assert.equal(MPR_MIN_RATING, 0);
  assert.equal(MPR_MAX_RATING, 4999);
  assert.equal(mprExpectedScore(2500, 2500), 0.5);
  assert.equal(mprRatingDelta(2500, 2500, 1), 65);
  assert.equal(mprRatingDelta(2500, 2500, 0), -65);
  assert.equal(mprApplyDelta(2500, 65), 2565);
  assert.equal(mprApplyDelta(2500, -65), 2435);
  assert.equal(MPR_ENGINE_CONFIG.kFactor, 130);
});

test("2. selisih rating: favorit menang lebih sedikit, underdog menang lebih banyak", () => {
  const favouriteWin = mprRatingDelta(4000, 3000, 1);
  const underdogWin = mprRatingDelta(3000, 4000, 1);
  const favouriteLoss = mprRatingDelta(4000, 3000, 0);
  const underdogLoss = mprRatingDelta(3000, 4000, 0);

  assert.ok(favouriteWin > 0 && favouriteWin < 65);
  assert.ok(underdogWin > 65);
  // Elo zero-sum antar pemain: kemenangan favorit = kekalahan underdog.
  assert.equal(favouriteLoss, -underdogWin);
  assert.equal(underdogLoss, -favouriteWin);
  assert.ok(favouriteLoss < 0 && underdogLoss < 0);
});

test("3. MPR selalu dijepit ke 0–4.999", () => {
  assert.equal(mprClampRating(-500), 0);
  assert.equal(mprClampRating(8000), 4999);
  assert.equal(mprClampRating(3499.6), 3500);
  assert.equal(mprClampRating(null), 0);
  assert.equal(mprApplyDelta(4999, 100), 4999);
  assert.equal(mprApplyDelta(0, -100), 0);

  const top = calculateMprSingles({ rating: 4999 }, { rating: 4999 }, "A");
  assert.equal(top.playerA.delta, 65);
  assert.equal(top.playerA.newRating, 4999);

  const bottom = calculateMprSingles({ rating: 0 }, { rating: 0 }, "B");
  assert.equal(bottom.playerA.delta, -65);
  assert.equal(bottom.playerA.newRating, 0);
});

test("4. lima kategori dengan batas tepat", () => {
  assert.deepEqual(
    MPR_CATEGORIES.map((category) => [category.label, category.minRating, category.maxRating]),
    [
      ["Novice", 0, 1999],
      ["Beginner", 2000, 2999],
      ["Intermediate", 3000, 3499],
      ["Upper Intermediate", 3500, 3999],
      ["Advanced", 4000, 4999],
    ]
  );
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
  for (const [rating, key] of cases) {
    assert.equal(mprCategory(rating), key, String(rating));
  }
  assert.equal(mprCategoryLabel(3250), "Intermediate");
});

test("5. rating awal lima pilihan registrasi dan default 1500", () => {
  assert.equal(MPR_DEFAULT_INITIAL_RATING, 1500);
  assert.equal(MPR_STARTING_RATING, 1500);
  assert.deepEqual(MPR_INITIAL_RATINGS, {
    novice: 1500,
    beginner: 2500,
    intermediate: 3000,
    "upper-intermediate": 3500,
    advanced: 4000,
  });
  assert.deepEqual(
    MPR_PLAYER_LEVELS.map((level) => [level.key, level.initialRating]),
    [
      ["novice", 1500],
      ["beginner", 2500],
      ["intermediate", 3000],
      ["upper-intermediate", 3500],
      ["advanced", 4000],
    ]
  );
  assert.equal(mprInitialRating("novice"), 1500);
  assert.equal(mprInitialRating("advanced"), 4000);
  // Nilai lama tetap terbaca, tetapi tidak pernah ditawarkan.
  assert.equal(mprInitialRating("newbie"), 1500);
  assert.equal(mprInitialRating("low-intermediate"), 3000);
  assert.equal(mprInitialRating("competitive"), 4000);
  assert.equal(mprInitialRating(null), 1500);
  assert.equal(mprInitialRating("tidak-dikenal"), 1500);
});

test("6. singles: Elo individual berdasarkan rating masing-masing", () => {
  const calc = calculateMprSingles({ userId: "a", rating: 3000 }, { userId: "b", rating: 3000 }, "A");
  assert.equal(calc.playerA.delta, 65);
  assert.equal(calc.playerB.delta, -65);
  assert.equal(calc.playerA.newRating, 3065);
  assert.equal(calc.playerB.newRating, 2935);
});

test("7. doubles: rata-rata tim sebelum laga, satu delta untuk kedua rekan", () => {
  const calc = calculateMprDoubles(
    [
      { userId: "a1", rating: 2000 },
      { userId: "a2", rating: 3000 },
    ],
    [
      { userId: "b1", rating: 2000 },
      { userId: "b2", rating: 3000 },
    ],
    1
  );

  assert.equal(calc.team1Avg, 2500);
  assert.equal(calc.team2Avg, 2500);
  assert.equal(calc.team1Delta, 65);
  assert.equal(calc.team2Delta, -65);
  // Kedua rekan satu tim mendapat delta yang sama.
  assert.deepEqual(
    calc.team1Results.map((row) => row.delta),
    [65, 65]
  );
  assert.deepEqual(
    calc.team2Results.map((row) => row.delta),
    [-65, -65]
  );
  assert.deepEqual(
    calc.team1Results.map((row) => row.newRating),
    [2065, 3065]
  );
});

test("8. calculateMatchRatings: tim ganda memakai rata-rata dan zero-sum", () => {
  const calc = calculateMatchRatings({
    side1: {
      players: [
        { userId: "a1", rating: 2000 },
        { userId: "a2", rating: 3000 },
      ],
      games: 6,
    },
    side2: {
      players: [
        { userId: "b1", rating: 2400 },
        { userId: "b2", rating: 2600 },
      ],
      games: 3,
    },
    winnerSide: 1,
  });

  assert.equal(calc.side1Rating, 2500);
  assert.equal(calc.side2Rating, 2500);
  assert.equal(calc.side1.delta, 65);
  assert.equal(calc.side2.delta, -65);
  assert.deepEqual(
    calc.outcomes.map((row) => [row.userId, row.delta, row.matchResult]),
    [
      ["a1", 65, "win"],
      ["a2", 65, "win"],
      ["b1", -65, "loss"],
      ["b2", -65, "loss"],
    ]
  );
});

test("9. besar skor tidak memengaruhi MPR; hanya menang/kalah", () => {
  const base = {
    side1: { players: [{ userId: "a", rating: 3000 }] },
    side2: { players: [{ userId: "b", rating: 3000 }] },
    winnerSide: 1,
  };
  const close = calculateMatchRatings({ ...base, side1: { ...base.side1, games: 6 }, side2: { ...base.side2, games: 5 } });
  const blowout = calculateMatchRatings({ ...base, side1: { ...base.side1, games: 50 }, side2: { ...base.side2, games: 0 } });

  assert.equal(close.outcomes[0].delta, blowout.outcomes[0].delta);
  assert.equal(close.outcomes[0].ratingAfter, blowout.outcomes[0].ratingAfter);
  assert.equal(close.outcomes[1].delta, blowout.outcomes[1].delta);
});

test("10. validasi: WO, retired, dibatalkan, dan skor tidak valid dikecualikan", () => {
  assert.equal(validateMatchForMpr({ isWalkover: true }).exclusionReason, "walkover");
  assert.equal(validateMatchForMpr({ isRetired: true }).exclusionReason, "retired");
  assert.equal(validateMatchForMpr({ isCancelled: true }).exclusionReason, "cancelled");
  assert.equal(
    validateMatchForMpr({ team1Games: 5, team2Games: 5, winnerSide: 1 }).exclusionReason,
    "invalid_score"
  );
  assert.equal(
    validateMatchForMpr({ team1Games: 3, team2Games: 6, winnerSide: 1 }).exclusionReason,
    "invalid_score"
  );
  assert.equal(validateMatchForMpr({ team1Games: 0, team2Games: 11, winnerSide: 2 }).counted, true);
  assert.equal(validateMatchForMpr({ team1Games: 30, team2Games: 28, winnerSide: 1 }).counted, true);
});

test("11. rekalculasi kronologis dari rating awal", () => {
  const result = recalculatePlayerMpr({
    initialRating: 2500,
    matches: [
      { matchDate: daysAgo(3), opponentRating: 2500, result: "win" },
      { matchDate: daysAgo(2), opponentRating: 2500, result: "loss" },
      { matchDate: daysAgo(1), opponentRating: 2500, result: "win" },
    ],
  });

  // +65, lalu -70 (rating naik membuat kekalahan lebih mahal), lalu +65 = 2560.
  assert.equal(result.validMatches, 3);
  assert.equal(result.rating, 2560);
  assert.equal(result.lastDelta, 65);

  // Urutan input acak tetap diproses kronologis.
  const shuffled = recalculatePlayerMpr({
    initialRating: 2500,
    matches: [
      { matchDate: daysAgo(1), opponentRating: 2500, result: "win" },
      { matchDate: daysAgo(3), opponentRating: 2500, result: "win" },
      { matchDate: daysAgo(2), opponentRating: 2500, result: "loss" },
    ],
  });
  assert.equal(shuffled.rating, result.rating);
});

test("12. pemain baru langsung punya MPR; tidak ada status keandalan", async () => {
  const core = await import("../../src/lib/rating/mpr-core.mjs");
  assert.equal(core.MPR_RELIABLE_MATCHES, undefined);
  assert.equal(core.mprReliabilityLabel, undefined);
  assert.equal(core.mprIsCalibrating, undefined);
  assert.equal(core.MPR_WINDOW_MATCHES, undefined);

  const first = calculateMprSingles({ rating: 1000 }, { rating: 1000 }, "A");
  assert.equal(first.playerA.oldRating, 1000);
  assert.equal(first.playerA.newRating, 1065);
});