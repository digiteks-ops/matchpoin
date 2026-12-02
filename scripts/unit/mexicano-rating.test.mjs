import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  flattenRounds,
  generateSchedule,
  isSwapSafe,
  playCountSummary,
  regenerateAfterSwap,
} from "../../src/lib/matches/mexicano-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

function ratedPlayers(ratings) {
  return ratings.map((rating, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
    rating,
  }));
}

function unratedPlayers(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
  }));
}

function teamSum(team, ratingById) {
  return team.reduce((total, id) => total + ratingById.get(id), 0);
}

test("doubles memakai rating nyata: tim terkuat dipasangkan dengan terlemah", () => {
  const players = ratedPlayers([1500, 1400, 1300, 1200]);
  const round = generateSchedule({ players, mode: "doubles", matchCount: 1 })[0];
  const [match] = round.matches;
  const ratingById = new Map(players.map((player) => [player.id, player.rating]));

  assert.equal(teamSum(match.teamA, ratingById), teamSum(match.teamB, ratingById));
  assert.deepEqual(match.teamA, ["p1", "p4"]);
  assert.deepEqual(match.teamB, ["p2", "p3"]);
});

test("singles memilih lawan dengan rating paling berdekatan", () => {
  const players = ratedPlayers([1500, 1490, 1300, 1290]);
  const rounds = generateSchedule({ players, mode: "singles", matchCount: 2 });
  const pairs = flattenRounds(rounds).map((match) =>
    [match.teamA[0], match.teamB[0]].sort().join("-")
  );

  assert.deepEqual(new Set(pairs), new Set(["p1-p2", "p3-p4"]));
});

test("singles tetap memvariasikan lawan setelah pasangan terdekat habis", () => {
  const players = ratedPlayers([1500, 1490, 1300, 1290]);
  const rounds = generateSchedule({ players, mode: "singles", matchCount: 6 });
  const pairs = flattenRounds(rounds).map((match) =>
    [match.teamA[0], match.teamB[0]].sort().join("-")
  );

  assert.equal(pairs.length, 6);
  assert.equal(new Set(pairs).size, 6);
});

test("tanpa rating lengkap, urutan daftar tetap menjadi fallback deterministik", () => {
  const base = unratedPlayers(8);
  const nullRatings = base.map((player) => ({ ...player, rating: null }));
  const partialRatings = base.map((player, index) => ({
    ...player,
    rating: index < 3 ? 4.5 : null,
  }));
  const expected = generateSchedule({ players: base, mode: "doubles", matchCount: 4 });

  assert.deepEqual(
    generateSchedule({ players: nullRatings, mode: "doubles", matchCount: 4 }),
    expected
  );
  assert.deepEqual(
    generateSchedule({ players: partialRatings, mode: "doubles", matchCount: 4 }),
    expected
  );
});

test("rating tetap menjaga jumlah bermain dalam selisih satu match", () => {
  const players = ratedPlayers([1500, 1475, 1450, 1425, 1400, 1375, 1350, 1325, 1300]);
  const rounds = generateSchedule({ players, mode: "doubles", matchCount: 5 });
  const summary = playCountSummary(rounds, players);

  assert.equal(flattenRounds(rounds).length, 5);
  assert.ok(summary.spread <= 1, `selisih bermain: ${summary.spread}`);
});

test("regenerate setelah tukar manual memakai rating dan menjaga match berikutnya seimbang", () => {
  const players = ratedPlayers([1500, 1460, 1420, 1380, 1340, 1300, 1260, 1220]);
  const seedOrder = players.map((player) => player.id);
  const rounds = generateSchedule({ players, mode: "doubles", seedOrder, matchCount: 5 });
  const flat = flattenRounds(rounds);
  const edited = flat[0];
  const fromId = edited.teamA[0];
  const toId = flat[1].teamB[0];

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
  const ratingById = new Map(players.map((player) => [player.id, player.rating]));

  assert.equal(after.length, 5);
  for (const match of after.filter((entry) => entry.roundIndex > 0)) {
    const gap = Math.abs(teamSum(match.teamA, ratingById) - teamSum(match.teamB, ratingById));
    assert.ok(gap <= 1, `selisih rating match berikutnya terlalu besar: ${gap}`);
  }
});

test("tukar pemain hanya aman bila tidak ada skor tersimpan pada ronde itu atau setelahnya", () => {
  assert.equal(isSwapSafe([], 0), true);
  assert.equal(isSwapSafe([0], 0), false);
  assert.equal(isSwapSafe([1], 0), false);
  assert.equal(isSwapSafe([2], 1), false);
  assert.equal(isSwapSafe([0], 1), true);
  assert.equal(isSwapSafe(new Set([0, 1]), 2), true);
});

test("scheduler mengirim rating, mengunci hanya match tersimpan, dan tetap ranked", async () => {
  const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
  const hostRecordService = await read("src/lib/services/host-record-service.ts");

  // Rating ikut dikirim ke mesin pairing.
  assert.match(scheduler, /rating: player\.rating \?\? null/);
  assert.match(scheduler, /Sistem memakai[\s\S]*?rating terbaru agar setiap match seimbang/);

  // Hanya match yang sudah tersimpan yang dibekukan. Match yang belum disubmit
  // tetap bisa ditukar pemainnya, dan skor tersimpan bisa dibuka lagi lewat
  // status `editing` tanpa membuka susunan pemainnya.
  assert.match(scheduler, /const lineupLocked = isScoreLocked\(draft\.status\)/);
  assert.match(scheduler, /const scoreLocked = !canTypeScore\(draft\.status\) \|\| bulkSaving/);
  assert.match(scheduler, /assignPlayerInRound\(/);
  assert.match(scheduler, /hasSavedAtOrAfter/);
  assert.match(scheduler, /savedMatchIds/);
  assert.doesNotMatch(scheduler, /isSwapSafe\(savedRoundIndexes/);
  assert.match(scheduler, /disabled=\{lineupLocked\}/);
  assert.match(scheduler, /disabled=\{disabled\}/);

  // Perubahan struktural dikunci setelah skor pertama tersimpan.
  assert.match(scheduler, /const scheduleLocked = hasAnySavedScore;/);
  assert.match(scheduler, /guardScheduleLocked/);
  assert.match(scheduler, /Mulai Sesi Baru/);
  assert.match(scheduler, /setHasSavedScore\(true\)/);

  // Hasil yang diinput host tetap ranked.
  assert.match(hostRecordService, /is_ranked: true/);
});