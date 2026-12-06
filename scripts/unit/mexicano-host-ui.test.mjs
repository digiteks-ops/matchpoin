import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const dashboard = await read("src/app/(protected)/player/page.tsx");
const hostDashboard = await read("src/app/host/page.tsx");
const createHub = await read("src/app/host/matches/new/page.tsx");
const mexicanoPage = await read("src/app/host/matches/mexicano/page.tsx");
const recordPage = await read("src/app/host/matches/record/page.tsx");
const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
const hostMatchRoute = await read("src/app/api/host/matches/route.ts");
const hostRecordService = await read("src/lib/services/host-record-service.ts");

test("dashboard pemain memakai teks rating komunitas", () => {
  assert.match(dashboard, /Pantau rating komunitas kamu\./);
  assert.doesNotMatch(dashboard, /Atur jadwal tanding dan pantau rating kamu\./);
});

test("host melihat Buat Pertandingan, bukan Cari Lawan", () => {
  assert.match(dashboard, /isHostAccount \? \(/);
  assert.match(dashboard, /href="\/host\/matches\/new"/);
  assert.match(dashboard, /Buat Pertandingan/);
  assert.match(hostDashboard, /Buat Pertandingan/);
  assert.doesNotMatch(hostDashboard, /Catat Hasil/);
});

test("halaman Buat Pertandingan menawarkan Mexicano dan Catat Hasil", () => {
  assert.match(createHub, /Mexicano/);
  assert.match(createHub, /href="\/host\/matches\/mexicano"/);
  assert.match(createHub, /href="\/host\/matches\/record"/);
  assert.match(createHub, /Catat Hasil/);
  assert.doesNotMatch(createHub, /Presisi/);
  assert.doesNotMatch(createHub, /Ajukan Slot/);
  assert.doesNotMatch(createHub, /href="\/matches\/new"/);
  assert.match(recordPage, /Catat Hasil/);
  assert.doesNotMatch(recordPage, /Presisi/);
  // Tidak ada lagi label ranked/unranked: semua hasil host dihitung ke MPR.
  assert.doesNotMatch(createHub, /MatchRankBadge/);
  assert.doesNotMatch(recordPage, /MatchRankBadge/);
  assert.doesNotMatch(createHub, /ranked match/i);
});

test("halaman Mexicano dijaga role host dan hanya memakai pemain terdaftar", () => {
  assert.match(mexicanoPage, /requirePageHost\(/);
  assert.match(mexicanoPage, /\/host\/matches\/mexicano/);
  assert.match(mexicanoPage, /getPublicPlayers/);
  assert.match(mexicanoPage, /candidates=\{candidates\}/);
  assert.match(mexicanoPage, /<MexicanoScheduler/);
});

test("scheduler memakai pemain terdaftar, total match, dan submit skor langsung", () => {
  assert.match(scheduler, /value: "doubles", label: "Ganda 2 vs 2"/);
  assert.match(scheduler, /value: "singles", label: "Tunggal 1 vs 1"/);
  assert.match(scheduler, /regenerateAfterSwap/);
  assert.match(scheduler, /playCountSummary/);
  assert.match(scheduler, /Semua pemain bermain sama banyak/);
  assert.match(scheduler, /Pemain diganti\. Match setelah ini dibuat ulang otomatis\./);
  assert.match(scheduler, /Jumlah Match/);
  assert.match(scheduler, /Tambah Match/);
  assert.match(scheduler, /Buat Ulang Jadwal/);
  assert.match(scheduler, /generateSchedule/);
  assert.match(scheduler, /Aturan Pertandingan/);
  assert.doesNotMatch(scheduler, /Presisi/);
  assert.match(scheduler, /Simpan Semua Skor/);
  assert.equal(
    scheduler.indexOf("Aturan Pertandingan") < scheduler.indexOf("Tambah Match"),
    true,
    "tombol Tambah Match harus berada di dalam bagian Aturan Pertandingan"
  );
  assert.doesNotMatch(scheduler, /MatchRankBadge/);
  assert.match(scheduler, /form\.set\("source", "mexicano"\)/);
  assert.match(scheduler, /api\/host\/matches/);
  assert.doesNotMatch(scheduler, /Jumlah Ronde/);
  assert.doesNotMatch(scheduler, /Ronde Berikutnya/);
  assert.doesNotMatch(scheduler, /Lapangan/);
  assert.doesNotMatch(scheduler, /placeholder=\{`Nama pemain/);
});

test("rute skor Mexicano memakai idempotency key dan menerima rematch", () => {
  assert.match(hostMatchRoute, /source === "mexicano"/);
  assert.match(hostMatchRoute, /sourceId/);
  assert.match(hostRecordService, /const sourceDuplicate = sourceId/);
  assert.match(hostRecordService, /const blockedSubmission = isMexicano \? sourceDuplicate : duplicate/);
  assert.match(hostRecordService, /Semua pemain harus terdaftar di MATCHPOIN/);
});