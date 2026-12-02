import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  DUPLICATE_PLAYER_MESSAGE,
  filledSlotIds,
  findDuplicatePlayerId,
  selectablePlayers,
} from "../../src/lib/matches/lineup-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("filledSlotIds menggabungkan slot Tim A dan Tim B tanpa yang kosong", () => {
  assert.deepEqual(filledSlotIds(["a", "", "b"], ["c", null]), ["a", "b", "c"]);
  assert.deepEqual(filledSlotIds([], []), []);
  assert.deepEqual(filledSlotIds(undefined, undefined), []);
});

test("selectablePlayers membuang pemain yang sudah mengisi slot lain", () => {
  const options = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  const result = selectablePlayers(options, ["a", "b"], "");
  assert.deepEqual(result.map((p) => p.id), ["c", "d"]);
});

test("selectablePlayers tetap menampilkan pilihan yang sedang aktif", () => {
  const options = [{ id: "a" }, { id: "b" }];
  const result = selectablePlayers(options, ["a", "b"], "a");
  assert.deepEqual(result.map((p) => p.id), ["a"]);
});

test("nama pemain tidak bisa terisi 2x dalam satu match", () => {
  assert.equal(findDuplicatePlayerId(["a", "b", "a"]), "a");
  assert.equal(findDuplicatePlayerId(["a", "b", "c", "d"]), null);
  assert.equal(findDuplicatePlayerId(["", "", "x"]), null);
  assert.equal(findDuplicatePlayerId(undefined), null);
});

test("dua slot kosong bukan duplikat", () => {
  assert.equal(findDuplicatePlayerId(["", ""]), null);
  assert.equal(findDuplicatePlayerId([null, null]), null);
});

test("panel rotasi dan scheduler memakai aturan slot yang sama", async () => {
  const panel = await read("src/components/matches/match-rotation-panel.tsx");
  const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
  for (const source of [panel, scheduler]) {
    assert.match(source, /selectablePlayers\(/);
    assert.match(source, /filledSlotIds\(/);
    assert.match(source, /from "@\/lib\/matches\/lineup-core\.mjs"/);
  }
});

test("server juga menolak pemain ganda saat susunan tim diubah", async () => {
  const service = await read("src/lib/services/match-service.ts");
  assert.match(service, /import \{ DUPLICATE_PLAYER_MESSAGE \} from "@\/lib\/matches\/lineup-core\.mjs"/);
  assert.match(service, /throw new Error\(DUPLICATE_PLAYER_MESSAGE\)/);
  assert.match(DUPLICATE_PLAYER_MESSAGE, /satu posisi/);
});