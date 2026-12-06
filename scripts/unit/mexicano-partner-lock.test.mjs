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

test("host UI exposes the fixed partner mode during match creation", async () => {
  const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
  const mexicanoPage = await read("src/app/host/matches/mexicano/page.tsx");
  const createHub = await read("src/app/host/matches/new/page.tsx");

  assert.match(scheduler, /Pasangan Tetap/);
  assert.match(scheduler, /partnerLocks/);
  assert.match(mexicanoPage, /initialFixedPartnerMode/);
  assert.match(createHub, /\/host\/matches\/mexicano\?pairs=1/);
});

test("the lineup only locks once a partner is actually locked", async () => {
  // Turning the mode on without locking anyone must not freeze the player
  // dropdowns; that made the schedule uneditable for no reason.
  const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
  const lineup = scheduler.match(/const partnerLineupLocked = [^;]+;/)?.[0] ?? "";
  const locked = scheduler.match(/const lineupLocked =[\s\S]*?;/)?.[0] ?? "";

  assert.match(lineup, /locksActive/);
  assert.match(locked, /partnerLineupLocked/);
  assert.doesNotMatch(locked, /fixedPartnerMode && mode === "doubles"/);
});

test("every schedule rebuild threads the fixed partners", async () => {
  const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
  const appendCalls = scheduler.match(/appendRounds\(\{[\s\S]*?\}\)/g) ?? [];
  const swapCalls = scheduler.match(/regenerateAfterSwap\(\{[\s\S]*?\}\)/g) ?? [];

  assert.equal(appendCalls.length, 2, "both +1 Match paths must thread locks");
  for (const call of appendCalls) {
    assert.match(call, /partnerLocks: locksActive \? lockPairs : \[\]/);
  }
  assert.equal(swapCalls.length, 1, "the manual swap rebuild must thread locks");
  assert.match(swapCalls[0], /partnerLocks: locksActive \? lockPairs : \[\]/);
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
