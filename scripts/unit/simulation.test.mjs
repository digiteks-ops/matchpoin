import test from "node:test";
import assert from "node:assert/strict";
import {
  simulateCategory,
  SIMULATION_QUALIFIERS,
  SIMULATION_ROUNDS,
  SIMULATION_START_RATING,
} from "../../src/lib/tournaments/simulation-core.mjs";
import { MPR_DEFAULT_INITIAL_RATING, MPR_K_FACTOR } from "../../src/lib/rating/mpr-core.mjs";

const players = simulateCategory(24);

test("simulation uses 24 players starting at MPR 1500", () => {
  assert.equal(players.length, 24);
  assert.equal(SIMULATION_START_RATING, MPR_DEFAULT_INITIAL_RATING);
  assert.equal(SIMULATION_START_RATING, 1500);
  for (const player of players) {
    assert.equal(player.startRating, 1500);
    assert.equal(player.matchesPlayed, SIMULATION_ROUNDS);
    assert.equal(player.ratingChange, player.finalRating - 1500);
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

test("simulasi memakai Elo: menang selalu naik, kalah selalu turun", () => {
  const all = players.flatMap((player) => player.matches);
  assert.ok(all.length > 0);

  const wins = all.filter((match) => match.result === "win");
  const losses = all.filter((match) => match.result === "loss");
  assert.ok(wins.length > 0 && losses.length > 0);
  assert.ok(wins.every((match) => match.delta > 0));
  assert.ok(losses.every((match) => match.delta < 0));
  assert.ok(all.every((match) => match.kFactor === MPR_K_FACTOR));
});

test("delta bergantung pada selisih rating lawan", () => {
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
  assert.ok(upsetWin.match.delta > expectedWin.match.delta);
});

test("kategori MPR memakai salah satu dari lima label", () => {
  const allowed = [
    "Novice",
    "Beginner",
    "Intermediate",
    "Upper Intermediate",
    "Advanced",
  ];
  const labels = new Set(players.map((player) => player.category));
  for (const label of labels) {
    assert.ok(allowed.includes(label), label);
  }
});