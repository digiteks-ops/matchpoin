import test from "node:test";
import assert from "node:assert/strict";
import {
  simulateCategory,
  SIMULATION_QUALIFIERS,
  SIMULATION_ROUNDS,
  SIMULATION_START_RATING,
} from "../../src/lib/tournaments/simulation-core.mjs";
import {
  MPR_DEFAULT_RATING,
  MPR_DIFF_SCALE,
  mprClampRating,
} from "../../src/lib/rating/mpr-core.mjs";

const players = simulateCategory(24);

test("simulation uses 24 players starting at MPR 3000", () => {
  assert.equal(players.length, 24);
  assert.equal(SIMULATION_START_RATING, MPR_DEFAULT_RATING);
  assert.equal(SIMULATION_START_RATING, 3000);
  for (const player of players) {
    assert.equal(player.startRating, 3000);
    assert.equal(player.matchesPlayed, SIMULATION_ROUNDS);
    assert.equal(player.ratingChange, player.finalRating - 3000);
  }
});

test("every player meets a different opponent each round", () => {
  for (const player of players) {
    const opponents = new Set(player.matches.map((match) => match.opponent));
    const rounds = new Set(player.matches.map((match) => match.round));
    assert.equal(opponents.size, SIMULATION_ROUNDS);
    assert.equal(rounds.size, SIMULATION_ROUNDS);
    assert.ok(player.matches.every((match) => match.opponent !== player.name));
  }
});

test("the top 8 by rating qualify and the table is sorted by rating", () => {
  assert.equal(SIMULATION_QUALIFIERS, 8);
  assert.equal(players.filter((player) => player.qualified).length, 8);
  for (let index = 1; index < players.length; index += 1) {
    assert.ok(players[index - 1].finalRating >= players[index].finalRating);
  }
});

test("MPR laga mengikuti persentase game, bukan sekadar menang/kalah", () => {
  const all = players.flatMap((player) => player.matches);
  assert.ok(all.length > 0);
  assert.ok(all.every((match) => match.counted));

  // MPR_laga = MPR lawan sebelum laga + (persentase game - 0.5) x 4000, dijepit.
  for (const match of all) {
    const expected = mprClampRating(
      match.opponentRatingBefore + (match.gamePercentage - 0.5) * MPR_DIFF_SCALE
    );
    assert.ok(
      Math.abs(match.performanceRating - expected) <= 3,
      `performanceRating ${match.performanceRating} != ${expected}`
    );
  }

  const wins = all.filter((match) => match.result === "win");
  const losses = all.filter((match) => match.result === "loss");
  assert.ok(wins.length > 0 && losses.length > 0);
  assert.ok(wins.every((match) => match.gamePercentage > 0.5));
  assert.ok(losses.every((match) => match.gamePercentage < 0.5));
});

test("rating berubah dari performa game: menang sempit bisa turun", () => {
  const wins = players.flatMap((player) =>
    player.matches
      .filter((match) => match.result === "win")
      .map((match) => ({ player, match }))
  );
  const losses = players.flatMap((player) =>
    player.matches
      .filter((match) => match.result === "loss")
      .map((match) => ({ player, match }))
  );

  assert.ok(wins.some(({ match }) => match.delta > 0));
  assert.ok(losses.some(({ match }) => match.delta < 0));
  // Di MPR v3, menang tipis atas lawan lebih lemah dan kalah tipis atas lawan
  // jauh lebih kuat sama-sama bisa menggeser rating ke arah yang tidak terduga.
  assert.ok(wins.some(({ match }) => match.delta < 0), "narrow win vs weaker player");
  assert.ok(losses.some(({ match }) => match.delta > 0), "close loss vs stronger player");
});

test("rating changes depend on opponent strength", () => {
  const wins = players.flatMap((player) =>
    player.matches
      .filter((match) => match.result === "win")
      .map((match) => ({ player, match }))
  );
  const losses = players.flatMap((player) =>
    player.matches
      .filter((match) => match.result === "loss")
      .map((match) => ({ player, match }))
  );

  const upsetWin = wins.find(({ match }) => match.opponentRatingBefore > match.ratingBefore);
  const expectedWin = wins.find(({ match }) => match.opponentRatingBefore < match.ratingBefore);
  const badLoss = losses.find(({ match }) => match.opponentRatingBefore < match.ratingBefore);

  assert.ok(upsetWin, "expected at least one win over a higher-rated opponent");
  assert.ok(expectedWin, "expected at least one win over a lower-rated opponent");
  assert.ok(badLoss, "expected at least one loss to a lower-rated opponent");

  assert.ok(upsetWin.match.expected < 0.5);
  assert.ok(expectedWin.match.expected > 0.5);
  assert.ok(badLoss.match.expected > 0.5);
});

test("kategori MPR memakai label dari MPR_CATEGORIES", () => {
  const labels = new Set(players.map((player) => player.category));
  for (const label of labels) {
    assert.ok(
      [
        "Pemula Baru (Novice)",
        "Pemula / Rekreasi (Beginner)",
        "Menengah (Intermediate)",
        "Menengah Atas (Strong Club)",
        "Mahir (Advanced)",
      ].includes(label),
      label
    );
  }
});
