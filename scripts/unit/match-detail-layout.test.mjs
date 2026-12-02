import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const source = await readFile(
  new URL("../../src/components/matches/match-detail-client.tsx", import.meta.url),
  "utf8"
);

test("aturan pertandingan tampil di sidebar tepat di atas alur verifikasi", () => {
  const actionsCard = source.indexOf('>Aksi</CardTitle>');
  const rulesCard = source.indexOf(
    "<MatchRulesCard raceToScore={raceTo} courtSwitchAt={switchAt} />"
  );
  const verificationFlow = source.indexOf("Alur Verifikasi");

  assert.ok(actionsCard >= 0, "kartu Aksi harus ada");
  assert.ok(rulesCard >= 0, "kartu Aturan Pertandingan harus ada");
  assert.ok(verificationFlow >= 0, "Alur Verifikasi harus ada");
  assert.ok(rulesCard > actionsCard, "aturan harus berada di sidebar setelah kartu Aksi");
  assert.ok(rulesCard < verificationFlow, "aturan harus berada di atas Alur Verifikasi");
  // Hanya satu kartu aturan di halaman detail (tidak lagi di kolom utama).
  assert.equal(source.match(/<MatchRulesCard/g)?.length, 1);
});

test("tombol kirim hasil di sidebar dihapus, tetap tersedia di kartu hasil bawah", () => {
  assert.doesNotMatch(source, /viewer\.id && viewer\.isParticipant && !result/);
  assert.match(source, /canSubmitResult && \(\s*<Button/);
});

test("saran format aturan pertandingan memakai race to 6 poin", () => {
  assert.match(source, /const raceTo = DEFAULT_RACE_TO_SCORE;/);
});
