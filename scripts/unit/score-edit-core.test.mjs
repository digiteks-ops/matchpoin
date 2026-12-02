import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  canEditScore,
  canTypeScore,
  isScoreLocked,
  scoreButtonLabel,
} from "../../src/lib/matches/score-edit-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("skor terkunci setelah tersimpan dan selama mode perbaikan", () => {
  assert.equal(isScoreLocked("saved"), true);
  assert.equal(isScoreLocked("editing"), true);
  assert.equal(isScoreLocked("idle"), false);
  assert.equal(isScoreLocked("saving"), false);
});

test("tombol edit hanya muncul untuk skor tersimpan yang punya id match", () => {
  assert.equal(canEditScore("saved", "match-1"), true);
  assert.equal(canEditScore("saved", null), false);
  assert.equal(canEditScore("saved", ""), false);
  assert.equal(canEditScore("idle", "match-1"), false);
  assert.equal(canEditScore("editing", "match-1"), false);
  assert.equal(canEditScore("saving", "match-1"), false);
});

test("input skor bisa diketik saat idle dan saat mode perbaikan", () => {
  assert.equal(canTypeScore("idle"), true);
  assert.equal(canTypeScore("editing"), true);
  assert.equal(canTypeScore("saved"), false);
  assert.equal(canTypeScore("saving"), false);
});

test("label tombol simpan mengikuti status draft", () => {
  assert.equal(scoreButtonLabel("idle"), "Simpan Skor");
  assert.equal(scoreButtonLabel("saving"), "Menyimpan...");
  assert.equal(scoreButtonLabel("editing"), "Simpan Perubahan");
  assert.equal(scoreButtonLabel("saved"), "Tersimpan");
});

test("panel rotasi dan scheduler memakai alur edit skor yang sama", async () => {
  const panel = await read("src/components/matches/match-rotation-panel.tsx");
  const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
  for (const source of [panel, scheduler]) {
    assert.match(source, /from "@\/lib\/matches\/score-edit-core\.mjs"/);
    assert.match(source, /isScoreLocked\(draft\.status\)/);
    assert.match(source, /canTypeScore\(/);
    assert.match(source, /canEditScore\(/);
    assert.match(source, /scoreButtonLabel\(draft\.status\)/);
    // Skor yang sudah tersimpan diperbarui lewat endpoint PATCH per match,
    // bukan dikirim ulang sebagai match baru.
    assert.match(source, /method: "PATCH"/);
    assert.match(source, /\/api\/host\/matches\/\$\{[^}]+\}\/score/);
    // Status `editing` harus bertahan setelah halaman dimuat ulang.
    assert.match(source, /status: "editing"/);
  }
});

test("endpoint PATCH hanya mengubah skor match milik host", async () => {
  const route = await read("src/app/api/host/matches/[id]/score/route.ts");
  assert.match(route, /export async function PATCH/);
  assert.match(route, /requireApiRole\("host"\)/);
  assert.match(route, /updateHostMatchScore\(/);

  const service = await read("src/lib/services/host-record-service.ts");
  assert.match(service, /export async function updateHostMatchScore/);
  assert.match(service, /organizer_id/);
  // Hasil yang sudah dikonfirmasi atau sedang disengketakan tidak boleh diubah.
  assert.match(service, /under_review/);
  assert.match(service, /confirmed/);
});