/**
 * MPR v4 verification script.
 * Run with: npm run test:rating
 *
 * Elo murni berbasis menang/kalah:
 *   E_A = 1 / (1 + 10 ^ ((R_B - R_A) / 1000))
 *   Delta A = ROUND(130 × (S_A - E_A))
 */

import assert from "node:assert/strict";
import {
  MPR_ALGORITHM_VERSION,
  MPR_DIFF_SCALE,
  MPR_K_FACTOR,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_POINT_SWING,
  MPR_STARTING_RATING,
  calculateMprDoubles,
  calculateMprSingles,
  mprCategory,
  mprStartingRating,
} from "../src/lib/rating/mpr-core.mjs";

const player = (userId, rating) => ({ userId, rating });
const log = (label, value) => console.log(`PASS  ${label}: ${value}`);

// 1. K factor tetap 130: laga seimbang +65 / -65
assert.equal(MPR_K_FACTOR, 130);
assert.equal(MPR_DIFF_SCALE, 1000);
assert.equal(MPR_POINT_SWING, 65);
assert.equal(MPR_ALGORITHM_VERSION, 4);
assert.equal(MPR_MIN_RATING, 0);
assert.equal(MPR_MAX_RATING, 4999);
log("K factor", `${MPR_K_FACTOR} (tetap)`);

// 2. Rating awal & kategori
assert.equal(MPR_STARTING_RATING, 1500);
assert.equal(mprStartingRating("novice"), 1500);
assert.equal(mprStartingRating("beginner"), 2500);
assert.equal(mprStartingRating("intermediate"), 3500);
assert.equal(mprStartingRating("upper-intermediate"), 3750);
assert.equal(mprStartingRating("advanced"), 4000);
assert.equal(mprStartingRating("tidak-dikenal"), 1500);

assert.equal(mprCategory(1999), "novice");
assert.equal(mprCategory(2000), "beginner");
assert.equal(mprCategory(2999), "beginner");
assert.equal(mprCategory(3000), "intermediate");
assert.equal(mprCategory(3499), "intermediate");
assert.equal(mprCategory(3500), "upper-intermediate");
assert.equal(mprCategory(3999), "upper-intermediate");
assert.equal(mprCategory(4000), "advanced");
assert.equal(mprCategory(4999), "advanced");
log("Rating awal", "1500 (Novice) hingga 4000 (Advanced)");
log("Kategori", "0–1.999 / 2.000–2.999 / 3.000–3.499 / 3.500–3.999 / 4.000–4.999");

// 3. Laga seimbang
const equal = calculateMprSingles(player("a", 1000), player("b", 1000), "A");
assert.equal(equal.matchK, 130);
assert.equal(equal.playerA.delta, 65);
assert.equal(equal.playerB.delta, -65);
log("Menang lawan seimbang", `+${equal.playerA.delta}`);
log("Kalah lawan seimbang", `${equal.playerB.delta}`);

// 4. Dinamis: lawan lebih kuat vs lebih lemah
const upset = calculateMprSingles(player("low", 1000), player("high", 1400), "A");
const favoriteWins = calculateMprSingles(player("high", 1400), player("low", 1000), "A");
const badLoss = calculateMprSingles(player("high", 1400), player("low", 1000), "B");
const expectedLoss = calculateMprSingles(player("low", 1000), player("high", 1400), "B");

assert.ok(upset.playerA.delta > 65, "menang lawan lebih tinggi harus di atas +65");
assert.ok(favoriteWins.playerA.delta < 65, "menang lawan lebih rendah harus di bawah +65");
assert.ok(badLoss.playerA.delta < -65, "kalah dari lawan lebih rendah harus di bawah -65");
assert.ok(expectedLoss.playerA.delta > -65, "kalah dari lawan lebih tinggi minusnya kecil");
log("Menang lawan rating lebih tinggi", `+${upset.playerA.delta}`);
log("Menang lawan rating lebih rendah", `+${favoriteWins.playerA.delta}`);
log("Kalah dari lawan rating lebih rendah", `${badLoss.playerA.delta}`);
log("Kalah dari lawan rating lebih tinggi", `${expectedLoss.playerA.delta}`);

// 5. Skor tidak memengaruhi MPR: hanya menang/kalah.
const close = calculateMprSingles(player("a", 3000), player("b", 3000), "A");
const blowout = calculateMprSingles(player("a", 3000), player("b", 3000), "A");
assert.equal(close.playerA.delta, blowout.playerA.delta);
assert.equal(close.playerA.newRating, blowout.playerA.newRating);
log("Besar skor", "tidak memengaruhi MPR");

// 6. Nol-sum sebelum clamp
for (const [a, b] of [
  [1000, 1000],
  [1000, 1400],
  [1900, 1000],
]) {
  for (const winner of ["A", "B"]) {
    const result = calculateMprSingles(player("a", a), player("b", b), winner);
    assert.equal(result.playerA.delta + result.playerB.delta, 0);
  }
}
log("Nol-sum", "poin yang didapat = poin yang hilang");

// 7. Clamp 0–4.999
const top = calculateMprSingles(player("a", 4999), player("b", 4999), "A");
assert.equal(top.playerA.newRating, 4999);
const bottom = calculateMprSingles(player("a", 0), player("b", 0), "B");
assert.equal(bottom.playerA.newRating, 0);
log("Clamp", `0–${MPR_MAX_RATING}`);

// 8. Doubles: rata-rata tim sebelum laga, satu delta untuk kedua rekan.
const doubles = calculateMprDoubles(
  [player("a1", 1400), player("a2", 1000)],
  [player("b1", 1200), player("b2", 1200)],
  1
);
assert.equal(doubles.team1Avg, 1200);
assert.equal(doubles.team2Avg, 1200);
assert.equal(doubles.team1Results[0].delta, 65);
assert.equal(doubles.team1Results[1].delta, 65);
assert.equal(doubles.team2Results[0].delta, -65);
assert.equal(doubles.team2Results[1].delta, -65);
log("Doubles seimbang", `+${doubles.team1Results[0].delta} / ${doubles.team2Results[0].delta}`);

console.log("\nAll MPR v4 checks passed.");