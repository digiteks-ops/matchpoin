import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  appendRounds,
  flattenRounds,
  generateSchedule,
  normalizePartnerLocks,
  playCountSummary,
  regenerateAfterSwap,
} from "../../src/lib/matches/mexicano-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

function roster(ids) {
  return ids.map((id) => ({ id, name: id.toUpperCase() }));
}

function slotIds(round) {
  return round.matches.flatMap((match) => [...match.teamA, ...match.teamB]);
}

function pairPlaysTogether(round, a, b) {
  return round.matches.some(
    (match) =>
      (match.teamA.includes(a) && match.teamA.includes(b)) ||
      (match.teamB.includes(a) && match.teamB.includes(b))
  );
}

function assertLocksHold(rounds, locks) {
  for (const round of rounds) {
    const ids = slotIds(round);
    assert.equal(new Set(ids).size, ids.length, "no player appears twice in a round");
    for (const [a, b] of locks) {
      const active = ids.includes(a) || ids.includes(b);
      if (!active) continue;
      assert.ok(pairPlaysTogether(round, a, b), `${a}+${b} must stay together`);
    }
  }
}

/** Same check as {@link assertLocksHold} but returns a boolean instead of throwing. */
function assertLocksHoldQuietly(rounds, locks) {
  try {
    assertLocksHold(rounds, locks);
    return true;
  } catch {
    return false;
  }
}

test("normalizePartnerLocks keeps valid locks and frees the rest", () => {
  const players = roster(["a", "b", "c", "d", "e"]);
  const result = normalizePartnerLocks(players, [
    ["a", "b"],
    ["b", "c"],
    ["x", "y"],
    ["d", "d"],
  ]);

  assert.deepEqual(result.pairs, [["a", "b"]]);
  assert.deepEqual(result.freeAgents, ["c", "d", "e"]);
  assert.equal(result.dropped, 3);
});

test("fixed partners never split and six players play the same amount", () => {
  const players = roster(["a", "b", "c", "d", "e", "f"]);
  const locks = [
    ["a", "b"],
    ["c", "d"],
    ["e", "f"],
  ];
  const rounds = generateSchedule({
    players,
    mode: "doubles",
    matchCount: 3,
    partnerLocks: locks,
  });

  assert.equal(rounds.length, 3);
  assertLocksHold(rounds, locks);

  const summary = playCountSummary(rounds, players);
  assert.ok(summary.spread <= 1, `spread ${summary.spread} must stay balanced`);
});

test("fixed partners plus free agents keep every match complete and fair", () => {
  const players = roster(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
  const locks = [
    ["a", "b"],
    ["c", "d"],
    ["e", "f"],
  ];
  const rounds = generateSchedule({
    players,
    mode: "doubles",
    matchCount: 4,
    partnerLocks: locks,
  });

  assert.equal(flattenRounds(rounds).length, 4);
  assertLocksHold(rounds, locks);
  for (const round of rounds) {
    assert.equal(slotIds(round).length, 8);
    for (const match of round.matches) {
      assert.equal(match.teamA.length, 2);
      assert.equal(match.teamB.length, 2);
    }
  }

  const summary = playCountSummary(rounds, players);
  assert.ok(summary.spread <= 1, `spread ${summary.spread} must stay balanced`);
});

test("appendRounds keeps fixed partners on appended matches", () => {
  const players = roster(["a", "b", "c", "d", "e", "f"]);
  const locks = [
    ["a", "b"],
    ["c", "d"],
    ["e", "f"],
  ];
  const first = generateSchedule({
    players,
    mode: "doubles",
    matchCount: 1,
    partnerLocks: locks,
  });
  const next = appendRounds({
    rounds: first,
    players,
    mode: "doubles",
    count: 2,
    partnerLocks: locks,
  });

  assert.equal(flattenRounds(next).length, 3);
  assertLocksHold(next, locks);
});

test("without locks the generator keeps its previous output", () => {
  const players = roster(["a", "b", "c", "d", "e", "f", "g", "h"]);
  const base = generateSchedule({ players, mode: "doubles", matchCount: 3 });
  const emptyLocks = generateSchedule({
    players,
    mode: "doubles",
    matchCount: 3,
    partnerLocks: [],
  });

  assert.deepEqual(emptyLocks, base);
});

test("format Fix Partner dapat dipilih saat membuat pertandingan", async () => {
  const wizard = await read("src/components/matches/match-wizard.tsx");
  const detail = await read("src/components/matches/match-detail-client.tsx");

  assert.match(wizard, /Format Pasangan/);
  assert.match(wizard, /fix_partner/);
  assert.match(wizard, /Pasangan Fix Partner tidak dipilih saat pembuatan/);
  // Pasangan dikunci setelah match dibuat lewat kartu Pasangan Tetap.
  assert.match(detail, /MatchFixedPairPanel/);
  assert.match(detail, /Pasangan Tetap/);
});

test("lineup rotasi hanya terkunci untuk match tersimpan, bukan mode pasangan", async () => {
  // Mengaktifkan mode pasangan tidak boleh membekukan dropdown pemain; yang
  // membekukan hanya match yang skornya sudah disimpan.
  const panel = await read("src/components/matches/match-rotation-panel.tsx");
  const lineup = panel.match(/const lineupLocked = [^;]+;/)?.[0] ?? "";

  assert.match(lineup, /isSaved/);
  assert.match(lineup, /isEditing/);
  assert.doesNotMatch(lineup, /partnerLocks/);
  assert.match(panel, /partnerLocks\?: Array<\[string, string\]>;/);
});

test("every schedule rebuild threads the fixed partners", async () => {
  const panel = await read("src/components/matches/match-rotation-panel.tsx");
  const generateCalls = panel.match(/generateSchedule\(\{[\s\S]*?\}\)/g) ?? [];
  const appendCalls = panel.match(/appendRounds\(\{[\s\S]*?\}\)/g) ?? [];
  const swapCalls = panel.match(/regenerateAfterSwap\(\{[\s\S]*?\}\)/g) ?? [];
  const allCalls = [...generateCalls, ...appendCalls, ...swapCalls];

  assert.ok(allCalls.length >= 5, "semua jalur rebuild jadwal harus ditemukan");
  for (const call of allCalls) {
    assert.match(call, /partnerLocks: lockPairs/);
  }
});

test("rebuilding later rounds after a swap keeps fixed partners", () => {
  const players = roster(["a", "b", "c", "d", "e", "f", "g", "h"]);
  const locks = [
    ["a", "b"],
    ["c", "d"],
  ];
  // Five matches is enough that the rounds rebuilt after the swap have to make
  // their own pairing decisions; a one-round schedule would hide a lost lock.
  const rounds = generateSchedule({
    players,
    mode: "doubles",
    matchCount: 5,
    partnerLocks: locks,
  });
  const first = rounds[0];
  const [fromId, toId] = [first.matches[0].teamA[0], first.matches[0].teamB[0]];
  const seedOrder = players.map((player) => player.id);

  const rebuilt = regenerateAfterSwap({
    players,
    mode: "doubles",
    seedOrder,
    rounds,
    roundIndex: 0,
    fromId,
    toId,
    partnerLocks: locks,
  }).rounds;
  const withoutLocks = regenerateAfterSwap({
    players,
    mode: "doubles",
    seedOrder,
    rounds,
    roundIndex: 0,
    fromId,
    toId,
  }).rounds;

  assertLocksHold(rebuilt.slice(1), locks);
  assert.equal(flattenRounds(rebuilt).length, flattenRounds(rounds).length);
  // Guards the assertion itself: if the no-lock rebuild also held the pairs,
  // this test would pass even when the scheduler dropped the locks.
  assert.ok(
    !assertLocksHoldQuietly(withoutLocks.slice(1), locks),
    "the scenario must be one where dropping locks actually splits a pair"
  );
});
