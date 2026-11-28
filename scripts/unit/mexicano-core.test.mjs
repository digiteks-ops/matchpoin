import assert from "node:assert/strict";
import test from "node:test";
import {
  computePlayCounts,
  flattenRounds,
  generateRounds,
  limitRoundsToMatchCount,
  matchesPerRound,
  playCountSummary,
  regenerateAfterSwap,
  swapPlayerInRound,
} from "../../src/lib/matches/mexicano-core.mjs";

function makePlayers(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
  }));
}

function roundSlots(round) {
  return round.matches.flatMap((match) => [...match.teamA, ...match.teamB]);
}

test("doubles uses four players per court and keeps everyone playing", () => {
  const players = makePlayers(8);
  const rounds = generateRounds({ players, mode: "doubles", count: 2 });

  assert.equal(rounds.length, 2);
  for (const round of rounds) {
    assert.equal(round.matches.length, 2);
    assert.equal(round.resting.length, 0);
    assert.equal(roundSlots(round).length, 8);
    assert.equal(new Set(roundSlots(round)).size, 8);
    for (const match of round.matches) {
      assert.equal(match.teamA.length, 2);
      assert.equal(match.teamB.length, 2);
    }
  }
});

test("doubles rotates rest so six players all play the same amount", () => {
  const players = makePlayers(6);
  const rounds = generateRounds({ players, mode: "doubles", count: 3 });
  const counts = computePlayCounts(rounds);

  for (const round of rounds) {
    assert.equal(round.matches.length, 1);
    assert.equal(round.resting.length, 2);
  }
  assert.deepEqual(
    players.map((player) => counts.get(player.id)),
    [2, 2, 2, 2, 2, 2]
  );
});

test("doubles pairs strongest with weakest on every court", () => {
  const players = makePlayers(8);
  const rounds = generateRounds({ players, mode: "doubles", count: 3 });
  const rank = new Map(players.map((player, index) => [player.id, index]));

  for (const round of rounds) {
    for (const match of round.matches) {
      const strengthA = match.teamA.reduce((sum, id) => sum + rank.get(id), 0);
      const strengthB = match.teamB.reduce((sum, id) => sum + rank.get(id), 0);
      assert.ok(
        Math.abs(strengthA - strengthB) <= 2,
        `team strength gap too large: ${strengthA} vs ${strengthB}`
      );
    }
  }
});

test("singles rotates opponents and keeps everyone playing", () => {
  const players = makePlayers(4);
  const rounds = generateRounds({ players, mode: "singles", count: 3 });

  const opponentPairs = rounds.flatMap((round) =>
    round.matches.map((match) => [match.teamA[0], match.teamB[0]].sort().join("-"))
  );

  assert.equal(new Set(opponentPairs).size, 6);
  for (const round of rounds) {
    assert.equal(round.matches.length, 2);
    assert.equal(new Set(roundSlots(round)).size, 4);
  }
  assert.deepEqual(
    players.map((player) => computePlayCounts(rounds).get(player.id)),
    [3, 3, 3, 3]
  );
});

test("singles spreads the bye fairly when the roster is odd", () => {
  const players = makePlayers(5);
  const rounds = generateRounds({ players, mode: "singles", count: 4 });
  const summary = playCountSummary(rounds, players);

  for (const round of rounds) {
    assert.equal(round.matches.length, 2);
    assert.equal(round.resting.length, 1);
  }
  assert.equal(summary.spread, 1);
  assert.ok(summary.min >= 3);
});

test("manual swap with a resting player rebuilds later rounds and keeps counts even", () => {
  const players = makePlayers(6);
  const rounds = generateRounds({ players, mode: "doubles", count: 3 });
  const seedOrder = players.map((player) => player.id);

  const round = rounds[0];
  const activeId = round.matches[0].teamA[0];
  const restingId = round.resting[0];
  assert.ok(activeId);
  assert.ok(restingId);

  const result = regenerateAfterSwap({
    players,
    mode: "doubles",
    seedOrder,
    rounds,
    roundIndex: 0,
    fromId: activeId,
    toId: restingId,
  });

  const edited = result.rounds[0];
  assert.ok(roundSlots(edited).includes(restingId));
  assert.ok(edited.resting.includes(activeId));
  assert.equal(new Set(roundSlots(edited)).size, 4);

  const counts = computePlayCounts(result.rounds);
  const values = players.map((player) => counts.get(player.id));
  assert.equal(Math.max(...values) - Math.min(...values), 0);
  assert.equal(result.seedOrder[result.seedOrder.indexOf(activeId)], activeId);
});

test("swapPlayerInRound exchanges two active players without duplicates", () => {
  const players = makePlayers(4);
  const [round] = generateRounds({ players, mode: "doubles", count: 1 });
  const first = round.matches[0].teamA[0];
  const second = round.matches[0].teamB[0];

  const swapped = swapPlayerInRound(round, first, second);
  assert.ok(swapped.matches[0].teamA.includes(second));
  assert.ok(swapped.matches[0].teamB.includes(first));
  assert.equal(new Set(roundSlots(swapped)).size, 4);
});

test("schedule counts total matches and trims the final round", () => {
  const players = makePlayers(8);
  assert.equal(matchesPerRound(players, "doubles"), 2);
  assert.equal(matchesPerRound(makePlayers(5), "singles"), 2);

  const rounds = generateRounds({ players, mode: "doubles", count: 3 });
  const limited = limitRoundsToMatchCount(rounds, 5);
  const flat = flattenRounds(limited);

  assert.equal(flat.length, 5);
  assert.equal(limited.length, 3);
  assert.equal(limited[2].matches.length, 1);
  assert.equal(flat[4].roundIndex, 2);
  assert.equal(new Set(flat.map((match) => match.id)).size, 5);
  assert.equal(flattenRounds(limitRoundsToMatchCount(rounds, 99)).length, 6);
});

test("manual swap keeps the requested total match count", () => {
  const players = makePlayers(8);
  const rounds = limitRoundsToMatchCount(
    generateRounds({ players, mode: "doubles", count: 3 }),
    5
  );
  const flat = flattenRounds(rounds);
  const edited = flat[1];
  const fromId = edited.teamA[0];
  const toId = flat[0].teamB[0];

  const result = regenerateAfterSwap({
    players,
    mode: "doubles",
    seedOrder: players.map((player) => player.id),
    rounds,
    roundIndex: edited.roundIndex,
    fromId,
    toId,
  });
  const limited = limitRoundsToMatchCount(result.rounds, 5);
  const after = flattenRounds(limited);

  assert.equal(after.length, 5);
  assert.ok(after[0].teamB.includes(fromId));
  assert.ok(after[1].teamA.includes(toId));
});