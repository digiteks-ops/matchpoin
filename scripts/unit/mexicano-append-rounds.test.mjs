import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  appendRounds,
  generateSchedule,
  playersPerMatch,
} from "../../src/lib/matches/mexicano-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

function roster(count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index + 1}`,
    name: `Pemain ${index + 1}`,
    rating: 1000 + index * 10,
  }));
}

function matchPlayerIds(round) {
  return round.matches.flatMap((match) => [...match.teamA, ...match.teamB]);
}

test("appendRounds menambah satu match tanpa mengubah ronde yang sudah ada", () => {
  const players = roster(4);
  const before = generateSchedule({ players, mode: "doubles", matchCount: 3 });
  const after = appendRounds({ rounds: before, players, mode: "doubles", count: 1 });

  assert.equal(before.length, 3);
  assert.equal(after.length, 4);
  // Ronde lama identik byte demi byte: match yang sudah tersimpan tetap beku.
  assert.equal(JSON.stringify(after.slice(0, 3)), JSON.stringify(before));
  assert.equal(after[3].index, 3);
});

test("match hasil append tidak memuat pemain ganda dan memakai semua pemain", () => {
  for (let count = 4; count <= 8; count += 1) {
    const players = roster(count);
    const before = generateSchedule({
      players,
      mode: count >= 4 ? "doubles" : "singles",
      matchCount: 2,
    });
    const after = appendRounds({
      rounds: before,
      players,
      mode: "doubles",
      count: 1,
    });

    const added = after[after.length - 1];
    const ids = matchPlayerIds(added);
    assert.equal(ids.length, playersPerMatch("doubles"));
    assert.equal(new Set(ids).size, ids.length, `duplikat untuk ${count} pemain`);
    for (const id of ids) {
      assert.ok(
        players.some((player) => player.id === id),
        `pemain asing ${id} untuk ${count} pemain`
      );
    }
  }
});

test("appendRounds menolak roster yang tidak cukup tanpa merusak ronde lama", () => {
  const rounds = generateSchedule({ players: roster(4), mode: "doubles", matchCount: 2 });
  const unchanged = appendRounds({ rounds, players: [], mode: "doubles", count: 1 });
  assert.equal(unchanged, rounds);
  assert.equal(unchanged.length, 2);
});

test("appendRounds membulatkan jumlah yang tidak valid menjadi no-op", () => {
  const rounds = generateSchedule({ players: roster(4), mode: "doubles", matchCount: 1 });
  assert.equal(appendRounds({ rounds, players: roster(4), mode: "doubles", count: 0 }), rounds);
  assert.equal(appendRounds({ rounds, players: roster(4), mode: "doubles", count: -1 }), rounds);
  assert.equal(
    appendRounds({ rounds, players: roster(4), mode: "doubles", count: Number.NaN }),
    rounds
  );
});

test("tombol +1 Match tersedia di panel rotasi dan scheduler Mexicano", async () => {
  const panel = await read("src/components/matches/match-rotation-panel.tsx");
  const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");

  assert.match(panel, /appendRounds\(/);
  assert.match(panel, /\+1 Match/);
  assert.match(scheduler, /appendRounds\(/);
  // Jumlah match tidak lagi dibekukan oleh jadwal yang sudah tersimpan.
  assert.doesNotMatch(panel, /const addMatch = \(\) => \{\s*if \(scheduleLocked\)/);
  assert.doesNotMatch(scheduler, /function addMatch[\s\S]{0,200}guardScheduleLocked/);
});