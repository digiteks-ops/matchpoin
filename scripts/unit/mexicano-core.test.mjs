import assert from "node:assert/strict";
import test from "node:test";
import {
  assignPlayerInRound,
  computePlayCounts,
  flattenRounds,
  generateRounds,
  generateSchedule,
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

test("single-round swap keeps later rounds (and saved matches) untouched", () => {
  const players = makePlayers(4);
  const rounds = generateRounds({ players, mode: "doubles", count: 2 });
  assert.equal(rounds.length, 2);

  const target = rounds[0];
  const fromId = target.matches[0].teamA[0];
  const toId = target.matches[0].teamB[0];
  const swapped = swapPlayerInRound(target, fromId, toId);
  const nextRounds = rounds.map((round) => (round.index === 0 ? swapped : round));

  // Ronde setelahnya tidak berubah sehingga match yang sudah tersimpan aman.
  assert.deepEqual(nextRounds[1], rounds[1]);
  assert.ok(swapPlayerInRound(target, fromId, toId).matches[0].teamA.includes(toId));
});

test("pemain pengganti dari ronde lain bisa masuk tanpa duplikat dalam satu ronde", () => {
  const players = makePlayers(6);
  const rounds = generateRounds({ players, mode: "doubles", count: 2 });
  const fromId = rounds[0].matches[0].teamA[0];
  const round0Slots = new Set(roundSlots(rounds[0]));
  const toId = roundSlots(rounds[1]).find((id) => !round0Slots.has(id));

  assert.ok(toId, "butuh pemain dari ronde lain sebagai pengganti");
  const swapped = swapPlayerInRound(rounds[0], fromId, toId);
  const slots = roundSlots(swapped);

  assert.ok(slots.includes(toId));
  assert.ok(!slots.includes(fromId));
  assert.equal(new Set(slots).size, roundSlots(rounds[0]).length);
});

test("substitusi ke match tersimpan tidak mengubah roster match tersimpan", () => {
  const players = makePlayers(8);
  const [round] = generateRounds({ players, mode: "doubles", count: 1 });
  const [savedMatch, editedMatch] = round.matches;
  const fromId = editedMatch.teamA[0];
  const toId = savedMatch.teamA[0];
  const savedBefore = JSON.stringify(savedMatch);

  const next = assignPlayerInRound(
    round,
    editedMatch.id,
    fromId,
    toId,
    new Set([savedMatch.id])
  );

  const editedAfter = next.matches.find((match) => match.id === editedMatch.id);
  const savedAfter = next.matches.find((match) => match.id === savedMatch.id);
  assert.ok(editedAfter.teamA.includes(toId));
  assert.ok(!editedAfter.teamA.includes(fromId));
  // Match tersimpan tetap persis sama walaupun pemainnya juga dipakai di match lain.
  assert.equal(JSON.stringify(savedAfter), savedBefore);
});

test("menukar dua pemain dalam match yang sama tidak menggandakan nama", () => {
  const players = makePlayers(8);
  const [round] = generateRounds({ players, mode: "doubles", count: 1 });
  const [match] = round.matches;
  const fromId = match.teamA[0];
  const toId = match.teamB[0];

  const next = assignPlayerInRound(round, match.id, fromId, toId);
  const edited = next.matches.find((item) => item.id === match.id);
  const slots = [...edited.teamA, ...edited.teamB];

  assert.equal(new Set(slots).size, 4);
  assert.ok(edited.teamA.includes(toId));
  assert.ok(edited.teamB.includes(fromId));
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

test("9 players / 5 doubles matches spread play across the roster", () => {
  const players = makePlayers(9);
  const rounds = generateSchedule({ players, mode: "doubles", matchCount: 5 });
  const flat = flattenRounds(rounds);
  const summary = playCountSummary(rounds, players);

  assert.equal(flat.length, 5);
  assert.deepEqual(
    players.map((player) => summary.counts.get(player.id)).sort(),
    [2, 2, 2, 2, 2, 2, 2, 3, 3]
  );
  assert.equal(summary.spread, 1);
  assert.equal(summary.min, 2);
  assert.equal(summary.max, 3);
});

test("schedule keeps play counts within one match for every roster and match count", () => {
  const perMatchByMode = { doubles: 4, singles: 2 };

  for (const mode of ["doubles", "singles"]) {
    const perMatch = perMatchByMode[mode];
    for (let rosterSize = perMatch; rosterSize <= 17; rosterSize += 1) {
      const players = makePlayers(rosterSize);
      const maxMatches = 12 * matchesPerRound(players, mode);
      const caseLimit = Math.min(maxMatches, 42);

      for (let matchCount = 1; matchCount <= caseLimit; matchCount += 1) {
        const label = `${mode} · ${rosterSize} pemain · ${matchCount} match`;
        const rounds = generateSchedule({ players, mode, matchCount });
        const flat = flattenRounds(rounds);

        assert.equal(flat.length, matchCount, `${label}: total match`);
        for (const round of rounds) {
          assert.ok(
            round.matches.length <= matchesPerRound(players, mode),
            `${label}: terlalu banyak match dalam satu ronde`
          );
          const slots = round.matches.flatMap((match) => [
            ...match.teamA,
            ...match.teamB,
          ]);
          assert.equal(slots.length, round.matches.length * perMatch, `${label}: slot`);
          assert.equal(new Set(slots).size, slots.length, `${label}: pemain ganda`);
          assert.equal(new Set(round.resting).size, round.resting.length, `${label}: istirahat ganda`);
          for (const id of slots) {
            assert.ok(!round.resting.includes(id), `${label}: pemain main dan istirahat`);
          }
          assert.equal(rosterSize - slots.length, round.resting.length, `${label}: jumlah istirahat`);
        }

        const summary = playCountSummary(rounds, players);
        const totalSlots = flat.length * perMatch;
        assert.equal(summary.min, Math.floor(totalSlots / rosterSize), `${label}: min`);
        assert.equal(summary.max, Math.ceil(totalSlots / rosterSize), `${label}: max`);
        assert.ok(summary.spread <= 1, `${label}: selisih ${summary.spread}`);
      }
    }
  }
});

test("regenerate after swap keeps total matches and fairness on a partial last round", () => {
  const players = makePlayers(9);
  const seedOrder = players.map((player) => player.id);
  const rounds = generateSchedule({ players, mode: "doubles", seedOrder, matchCount: 5 });
  const flat = flattenRounds(rounds);

  const edited = flat[3];
  const fromId = edited.teamA[0];
  const toId = flat[0].teamB[0];

  const result = regenerateAfterSwap({
    players,
    mode: "doubles",
    seedOrder,
    rounds,
    roundIndex: edited.roundIndex,
    fromId,
    toId,
  });
  const after = flattenRounds(result.rounds);

  assert.equal(after.length, 5);
  assert.ok(after[3].teamA.includes(toId));
  const summary = playCountSummary(result.rounds, players);
  assert.ok(summary.spread <= 2, `selisih setelah tukar manual: ${summary.spread}`);
});