import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const detail = await read("src/components/matches/match-detail-client.tsx");
const panel = await read("src/components/matches/match-fixed-pair-panel.tsx");
const service = await read("src/lib/services/match-service.ts");
const route = await read("src/app/api/matches/[id]/fixed-pairs/route.ts");

test("form pasangan tetap tetap ada setelah pertandingan dibuat", () => {
  assert.match(detail, /import \{ MatchFixedPairPanel \} from "@\/components\/matches\/match-fixed-pair-panel";/);
  assert.match(detail, /<MatchFixedPairPanel/);
  assert.match(panel, /Pasangan Tetap/);
  assert.match(panel, /Tambah pasangan/);
  assert.match(panel, /pendaftar baru dari luar/);
});

test("kartu pasangan tetap posisinya di bawah jumlah pemain/susunan tim", () => {
  const panelIndex = detail.indexOf("<MatchFixedPairPanel");
  assert.ok(panelIndex > detail.indexOf("<MatchRotationPanel"), "panel harus setelah rotasi (kolom jumlah pemain)");
  assert.ok(panelIndex > detail.indexOf("[1, 2].map((teamNumber)"), "panel harus setelah susunan tim");
  assert.ok(panelIndex < detail.indexOf("</CardContent>", panelIndex), "panel harus di dalam kartu Susunan pemain");
});

test("hanya host yang bisa mengubah pasangan tetap dari halaman pertandingan", () => {
  assert.match(detail, /const canManageFixedPairs =/);
  assert.match(detail, /viewer\.isOrganizer/);
  assert.match(detail, /!isSinglesMatch/);
  assert.match(detail, /!match\.isChallenge/);
  assert.match(detail, /match\.status === "open" \|\| match\.status === "full"/);
});

test("panel menyimpan pasangan lewat API khusus host", () => {
  assert.match(panel, /\/api\/matches\/\$\{matchId\}\/fixed-pairs/);
  assert.match(panel, /method: "PATCH"/);
  assert.match(panel, /router\.refresh\(\)/);
  assert.match(route, /updateFixedPartnerPairs\(params\.id, user\.id, body\.pairs\)/);
  assert.match(service, /export async function updateFixedPartnerPairs/);
});

test("pasangan tetap divalidasi sebelum disimpan", () => {
  assert.match(panel, /Lengkapi kedua pemain pada setiap pasangan tetap\./);
  assert.match(panel, /Pasangan tetap harus berisi dua pemain berbeda\./);
  assert.match(panel, /Satu pemain hanya boleh berada dalam satu pasangan tetap\./);
  assert.match(panel, /findDuplicatePlayerId/);
  assert.match(panel, /MAX_FIXED_PAIRS = 8/);
  assert.match(service, /MAX_FIXED_PAIRS = 8/);
  assert.match(service, /Pasangan tetap harus berisi dua pemain terkonfirmasi yang berbeda\./);
  assert.match(service, /Satu pemain hanya boleh berada dalam satu pasangan tetap\./);
});

test("hanya ganda di luar turnamen dan ajakan sparring yang bisa pakai pasangan tetap", () => {
  assert.match(service, /Pasangan tetap hanya dapat diatur pada Open Match di luar turnamen\./);
  assert.match(service, /Pasangan tetap hanya dapat diatur pada pertandingan ganda\./);
  assert.match(service, /Pasangan tetap hanya dapat diubah selama pendaftaran masih dibuka\./);
});

test("pasangan tetap tersimpan di metadata dan dipakai generator rotasi", () => {
  assert.match(service, /fixed_partner_pairs: pairs\.length > 0 \? pairs : null/);
  assert.match(service, /fixed_partner_user_id: fixedPartnerUserId/);
  assert.match(detail, /match\.fixedPartnerPairs/);
  assert.match(detail, /partnerLocks=\{fixedPartnerLocks\}/);
});

test("partner tunggal lama tidak hilang ketika daftar pasangan dikosongkan", () => {
  assert.match(service, /\.\.\.\(pairs\.length > 0 \? \{ fixed_partner_user_id: fixedPartnerUserId \} : \{\}\)/);
});

test("pendaftar baru bisa langsung dikunci setelah permohonan diterima", () => {
  // Opsi pasangan hanya peserta terkonfirmasi; host menerima permohonan dulu
  // lewat alur Permohonan Bergabung yang sudah ada.
  assert.match(detail, /participant\.status === "confirmed"/);
  assert.match(panel, /participants\.map/);
});