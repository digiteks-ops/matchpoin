import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const detail = await read("src/components/matches/match-detail-client.tsx");
const panel = await read("src/components/matches/match-rotation-panel.tsx");
const rules = await read("src/components/matches/match-rules-card.tsx");
const constants = await read("src/lib/matches/constants.ts");
const service = await read("src/lib/services/match-service.ts");
const capacityRoute = await read("src/app/api/matches/[id]/capacity/route.ts");

test("host dapat mengatur jumlah pemain di samping jumlah match", () => {
  assert.match(panel, /Jumlah pemain/);
  assert.match(panel, /\/api\/matches\/\$\{parentMatchId\}\/capacity/);
  assert.match(detail, /maxPlayers=\{match\.maxPlayers\}/);
  assert.match(service, /export async function updateMatchCapacity/);
  assert.match(service, /max_players: capacity/);
  assert.match(capacityRoute, /updateMatchCapacity\(params\.id, user\.id, capacity\)/);
});

test("kolom jumlah match boleh dikosongkan dulu sebelum diisi angka baru", () => {
  // Input teks dengan state terpisah supaya host bisa menghapus angka lama
  // tanpa jadwal langsung dipaksa menjadi 1 match di tengah ketikan.
  assert.match(panel, /matchCountText/);
  assert.match(panel, /setMatchCountText\(event\.target\.value\.replace\(\/\\D\/g, ""\)\)/);
  assert.match(panel, /onBlur=\{commitMatchCount\}/);
  assert.match(panel, /commitMatchCount/);
  assert.match(panel, /if \(!Number\.isFinite\(parsed\) \|\| parsed < 1\)/);
  assert.match(panel, /type="text"\s+inputMode="numeric"\s+pattern="\[0-9\]\*"/);
  // Angka baru baru dipakai setelah Enter atau saat kolom ditinggalkan.
  assert.doesNotMatch(panel, /onChange=\{\(event\) => rebuild\(Number\(event\.target\.value\)/);
  // Tombol +/- tetap memakai jalur yang sama dan tetap menjaga minimal 1 match.
  assert.match(panel, /Math\.max\(1, Math\.floor\(count\) \|\| 1\)/);
});

test("open match ganda dengan lebih dari 4 pemain memakai rotasi otomatis", () => {
  assert.match(detail, /const isRotation =/);
  assert.match(detail, /match\.participants\.length > 4/);
  assert.match(detail, /<MatchRotationPanel/);
});

test("rotasi memakai generator Mexicano dan menghitung jumlah main", () => {
  assert.match(panel, /generateSchedule/);
  assert.match(panel, /regenerateAfterSwap/);
  assert.match(panel, /playCountSummary/);
  assert.match(panel, /Jumlah main pemain/);
  assert.match(panel, /Acak ulang/);
});

test("pasangan tetap dari Fix Partner diteruskan ke generator rotasi", () => {
  assert.match(panel, /partnerLocks\?: Array<\[string, string\]>;/);
  assert.match(panel, /const lockPairs = useMemo/);
  assert.equal(
    (panel.match(/partnerLocks: lockPairs/g) ?? []).length,
    6,
    "generateSchedule, appendRounds, dan regenerateAfterSwap harus menerima kunci pasangan"
  );
  assert.match(detail, /match\.fixedPartnerPairs/);
  assert.match(detail, /partnerLocks=\{fixedPartnerLocks\}/);
  assert.match(detail, /Pasangan Tetap/);
});

test("tim rotasi menampilkan saran keseimbangan dan bisa diubah host", () => {
  assert.match(panel, /Seimbang/);
  assert.match(panel, /MPR Tim A/);
  assert.match(panel, /canManage/);
  assert.match(panel, /changeSlot/);
});

test("setiap nama di rotasi Mexicano menampilkan rating", () => {
  assert.match(panel, /formatPlayerName/);
  assert.match(panel, /formatPlayerName\(option\.name, option\.rating\)/);
  assert.match(panel, /nameOf\(player\.id\)/);
});

test("rotasi memakai penomoran Match, bukan ronde", () => {
  assert.match(panel, /flattenRounds/);
  assert.match(panel, /Match \{index \+ 1\}/);
  assert.doesNotMatch(panel, /Ronde \{round\.index \+ 1\}/);
});

test("setiap match punya input skor, tombol submit, dan freeze setelah submit", () => {
  assert.match(panel, /saveScore/);
  assert.match(panel, /scoreButtonLabel\(draft\.status\)/);
  assert.match(panel, /Skor tersimpan/);
  assert.match(panel, /Nama pemain dikunci/);
  assert.match(panel, /\/api\/host\/matches/);
  assert.match(panel, /source", "mexicano"/);
  assert.match(panel, /lineupLocked/);
});

test("skor tersimpan bisa dibuka lagi lewat tombol Edit Skor", () => {
  assert.match(panel, /startEditingScore/);
  assert.match(panel, /cancelEditingScore/);
  assert.match(panel, /Edit Skor/);
  assert.match(panel, /canEditScore\(draft\.status, draft\.savedMatchId \?\? null\)/);
  // Input skor terbuka lagi saat `editing`, tetapi susunan pemain tetap terkunci.
  assert.match(panel, /const scoreLocked = !canTypeScore\(draft\.status\) \|\| !canManage/);
  assert.match(panel, /mode perbaikan skor/i);
});

test("hanya match tersimpan yang dikunci, match lain tetap bisa tukar pemain", () => {
  assert.match(panel, /lineupLocked = isSaved \|\| isEditing \|\| isSaving \|\| !canManage/);
  assert.match(panel, /assignPlayerInRound/);
  assert.match(panel, /hasSavedAtOrAfter/);
  assert.match(panel, /savedMatchIds/);
  assert.match(panel, /Match yang belum disubmit tetap bisa ditukar/);
  assert.doesNotMatch(panel, /canEditRound/);
  assert.doesNotMatch(panel, /lockedPlayerIds/);
});

test("aturan pertandingan tetap berupa saran race to 6 dan ganti sisi di 3", () => {
  assert.match(constants, /DEFAULT_RACE_TO_SCORE = 6/);
  assert.match(constants, /DEFAULT_COURT_SWITCH_AT = 3/);
  assert.match(rules, /Saran format/);
  assert.match(rules, /tidak wajib/);
});