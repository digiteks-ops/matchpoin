import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  EDITABLE_MATCH_STATUSES,
  MATCH_TITLE_MAX,
  MATCH_TITLE_MIN,
  MatchSettingsError,
  isEditableMatchStatus,
  normalizeSettingsRatingRange,
  normalizeSettingsSchedule,
  resolveSettingsCapacity,
} from "../../src/lib/matches/match-settings-core.mjs";
import { MPR_MAX, MPR_MIN } from "../../src/lib/rating/mpr-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const detail = await read("src/components/matches/match-detail-client.tsx");
const panel = await read("src/components/matches/match-settings-panel.tsx");
const service = await read("src/lib/services/match-service.ts");
const route = await read("src/app/api/matches/[id]/settings/route.ts");
const detailPage = await read("src/app/matches/[id]/page.tsx");

test("hanya pertandingan open/full yang boleh diedit", () => {
  assert.deepEqual(EDITABLE_MATCH_STATUSES, ["open", "full"]);
  assert.equal(isEditableMatchStatus("open"), true);
  assert.equal(isEditableMatchStatus("full"), true);
  assert.equal(isEditableMatchStatus("cancelled"), false);
  assert.equal(isEditableMatchStatus("completed"), false);
  assert.equal(isEditableMatchStatus(null), false);
  assert.equal(MATCH_TITLE_MIN, 3);
  assert.equal(MATCH_TITLE_MAX, 100);
});

test("rentang MPR rekomendasi dinormalisasi dan divalidasi", () => {
  assert.deepEqual(normalizeSettingsRatingRange(undefined, undefined), {
    min: MPR_MIN,
    max: MPR_MAX,
  });
  assert.deepEqual(normalizeSettingsRatingRange("1000", "2000"), { min: 1000, max: 2000 });
  assert.deepEqual(normalizeSettingsRatingRange(1200, null), { min: 1200, max: MPR_MAX });

  assert.throws(
    () => normalizeSettingsRatingRange(3000, 1000),
    (error) => error instanceof MatchSettingsError
  );
  assert.throws(
    () => normalizeSettingsRatingRange(-1, 2000),
    (error) => error instanceof MatchSettingsError
  );
  assert.throws(
    () => normalizeSettingsRatingRange(0, MPR_MAX + 1),
    (error) => error instanceof MatchSettingsError
  );
});

test("jadwal edit memakai WITA dan menolak jam atau tanggal yang salah", () => {
  const now = new Date("2026-01-01T00:00:00+08:00");
  const schedule = normalizeSettingsSchedule({
    matchDate: "2026-05-01",
    startTime: "19:00",
    endTime: "21:30",
    now,
  });
  assert.deepEqual(schedule, {
    matchDate: "2026-05-01",
    startTime: "19:00:00",
    endTime: "21:30:00",
    durationMinutes: 150,
  });

  assert.throws(
    () =>
      normalizeSettingsSchedule({
        matchDate: "2025-12-31",
        startTime: "19:00",
        endTime: "21:00",
        now,
      }),
    (error) => error instanceof MatchSettingsError
  );
  assert.throws(
    () =>
      normalizeSettingsSchedule({
        matchDate: "2026-05-01",
        startTime: "21:00",
        endTime: "20:00",
        now,
      }),
    (error) => error instanceof MatchSettingsError
  );
  assert.throws(
    () =>
      normalizeSettingsSchedule({
        matchDate: "2026-05-01",
        startTime: "19:00",
        endTime: "19:15",
        now,
      }),
    (error) => error instanceof MatchSettingsError
  );
  assert.throws(
    () =>
      normalizeSettingsSchedule({
        matchDate: "2026-05-01",
        startTime: "08:00",
        endTime: "21:00",
        now,
      }),
    (error) => error instanceof MatchSettingsError
  );
});

test("kapasitas tidak pernah turun di bawah peserta yang menempati slot", () => {
  const result = resolveSettingsCapacity({
    requestedOpenSlots: 0,
    reservedRowCount: 4,
    hostRowCount: 1,
    minimumPlayers: 2,
    logicalPlayers: 2,
  });
  assert.equal(result.capacity, 4);
  assert.ok(result.openSlots >= 1);

  const roomy = resolveSettingsCapacity({
    requestedOpenSlots: 5,
    reservedRowCount: 1,
    hostRowCount: 1,
    minimumPlayers: 2,
    logicalPlayers: 2,
  });
  assert.equal(roomy.capacity, 6);
  assert.equal(roomy.openSlots, 5);
});

test("permohonan slot yang belum diterima tidak menahan jumlah pemain", () => {
  // Host memutuskan kapasitas. Baris pending tidak ikut dihitung sebagai
  // reservedRowCount, jadi host tetap boleh menurunkan jumlah pemain selama
  // pemain terkonfirmasi masih muat.
  const pendingOnly = resolveSettingsCapacity({
    requestedOpenSlots: 1,
    reservedRowCount: 1,
    hostRowCount: 1,
    minimumPlayers: 2,
    logicalPlayers: 2,
  });
  assert.deepEqual(pendingOnly, { capacity: 2, openSlots: 1 });

  // Service menghitung reserved dari status host/confirmed/invited, bukan
  // semua baris aktif.
  assert.match(service, /const reservedRows = activeRows\.filter/);
  assert.match(service, /status === "confirmed" \|\| status === "invited"/);
  assert.match(service, /reservedRowCount: reservedRows\.length/);
  assert.doesNotMatch(service, /activeRowCount: activeRows\.length/);
  assert.match(service, /Jumlah pemain minimal \$\{floor\} untuk pertandingan ini\./);
});

test("edit default tidak menambah slot melebihi format pertandingan", () => {
  // Host ikut bermain menempati satu slot: tunggal 2 pemain, ganda 4 pemain.
  const single = resolveSettingsCapacity({
    requestedOpenSlots: 1,
    reservedRowCount: 1,
    hostRowCount: 1,
    minimumPlayers: 2,
    logicalPlayers: 2,
  });
  assert.deepEqual(single, { capacity: 2, openSlots: 1 });

  const double = resolveSettingsCapacity({
    requestedOpenSlots: 3,
    reservedRowCount: 1,
    hostRowCount: 1,
    minimumPlayers: 4,
    logicalPlayers: 4,
  });
  assert.deepEqual(double, { capacity: 4, openSlots: 3 });
});

test("endpoint pengaturan hanya untuk host dan dibatasi laju", () => {
  assert.match(route, /export async function PATCH/);
  assert.match(route, /updateMatchSettings\(params\.id, user\.id/);
  assert.match(route, /enforceRateLimit\(`match-settings:\$\{user\.id\}`/);
  assert.match(route, /safeApiErrorMessage/);
  assert.match(service, /export async function updateMatchSettings/);
  assert.match(service, /assertOrganizer\(matchId, organizerUserId\)/);
});

test("service menolak ajakan sparring dan status di luar open/full", () => {
  assert.match(service, /isEditableMatchStatus\(match\.status\)/);
  assert.match(service, /Pengaturan hanya dapat diubah selama pendaftaran masih dibuka\./);
  assert.match(service, /Pengaturan pertandingan tidak dapat diubah pada ajakan sparring\./);
  assert.match(service, /resolveSettingsCapacity\(/);
  assert.match(service, /match_type: isPrivate \? "private" : "open"/);
});

test("kapasitas yang berubah menyinkronkan status pertandingan", () => {
  assert.match(service, /status: confirmedRows >= capacity\.capacity \? "full" : "open"/);
});

test("deskripsi tidak terhapus bila tidak dikirim", () => {
  assert.match(
    service,
    /\.\.\.\(input\.description !== undefined\s*\?\s*\{ description: \(input\.description \?\? ""\)\.trim\(\) \|\| null \}\s*:\s*\{\}\)/
  );
});

test("halaman detail mengirim data privasi dan kota untuk formulir edit", () => {
  assert.match(service, /is_private, created_at/);
  assert.match(service, /is_private: boolean \| null/);
  assert.match(service, /isPrivate: Boolean\(match\.is_private\) \|\| meta\.match_type === "private"/);
  assert.match(detailPage, /getActiveCities\(\)/);
  assert.match(detailPage, /cities=\{cities\}/);
});

test("panel edit pengaturan dirender untuk host selama pendaftaran dibuka", () => {
  assert.match(detail, /import \{\s*MatchSettingsPanel/);
  assert.match(detail, /<MatchSettingsPanel match=\{match\} cities=\{cities\} \/>/);
  assert.match(detail, /viewer\.isOrganizer/);
  assert.match(detail, /!match\.isChallenge/);
  assert.match(detail, /match\.status === "open" \|\| match\.status === "full"/);
});

test("panel menyimpan lewat API pengaturan lalu menyegarkan halaman", () => {
  assert.match(panel, /\/api\/matches\/\$\{match\.id\}\/settings/);
  assert.match(panel, /method: "PATCH"/);
  assert.match(panel, /router\.refresh\(\)/);
  assert.match(panel, /Edit Pengaturan/);
  assert.match(panel, /Simpan Pengaturan/);
  assert.match(panel, /Judul pertandingan minimal 3 karakter\./);
  assert.match(panel, /Rekomendasi MPR harus berupa angka 0–4\.999\./);
});

test("deskripsi mempertahankan baris baru saat disimpan dan ditampilkan", () => {
  // Panel mengirim deskripsi apa adanya (bukan trim) ...
  assert.match(panel, /description,\s*matchKind,/);
  assert.doesNotMatch(panel, /description: description\.trim\(\)/);
  // ... dan detail merender baris baru dengan whitespace-pre-line.
  assert.match(detail, /whitespace-pre-line/);
});

test("format pertandingan tunggal/ganda dapat diubah setelah dibuat", () => {
  assert.match(panel, /Format Pertandingan/);
  assert.match(panel, /MATCH_KIND_LABELS\[kind\]/);
  assert.match(panel, /changeMatchKind/);
  assert.match(panel, /matchKind,/);
  assert.match(route, /matchKind: text\(body\.matchKind\)/);
  assert.match(service, /nextMatchKind/);
  assert.match(service, /match_kind: nextMatchKind/);
  assert.match(service, /womens_doubles/);
  assert.match(service, /Ubah ke tunggal hanya bisa bila peserta terkonfirmasi maksimal 2 orang\./);
});

test("jam mulai dan selesai digabung menjadi satu kolom Jadwal Match", () => {
  assert.match(panel, /Jadwal Match/);
  assert.match(panel, /parseTimeRange/);
  assert.match(panel, /19:00 - 22:00/);
  assert.doesNotMatch(panel, /Jam Mulai/);
  assert.doesNotMatch(panel, /Jam Selesai/);
});