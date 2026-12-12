import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const dashboard = await read("src/app/(protected)/player/page.tsx");
const hostDashboard = await read("src/app/host/page.tsx");
const createRedirect = await read("src/app/host/matches/new/page.tsx");
const mexicanoRedirect = await read("src/app/host/matches/mexicano/page.tsx");
const recordPage = await read("src/app/host/matches/record/page.tsx");
const hostMatchRoute = await read("src/app/api/host/matches/route.ts");
const hostRecordService = await read("src/lib/services/host-record-service.ts");

test("dashboard pemain memakai teks rating komunitas", () => {
  assert.match(dashboard, /Pantau rating komunitas kamu\./);
  assert.doesNotMatch(dashboard, /Atur jadwal tanding dan pantau rating kamu\./);
});

test("host melihat Buat Pertandingan dan Catat Hasil di dasbor", () => {
  assert.match(dashboard, /isHostAccount \? \(/);
  assert.match(dashboard, /href="\/matches\/new"/);
  assert.match(dashboard, /Buat Pertandingan/);
  assert.match(hostDashboard, /Buat Pertandingan/);
  assert.match(hostDashboard, /Catat Hasil/);
  // Kartu Mexicano mandiri sudah dihapus; format Mexicano dipilih langsung di
  // wizard Buat Pertandingan.
  assert.doesNotMatch(hostDashboard, /host\/matches\/mexicano/);
});

test("semua pintu Buat Pertandingan bermuara di /matches/new", () => {
  assert.match(createRedirect, /redirect\("\/matches\/new"\)/);
  assert.match(mexicanoRedirect, /redirect\("\/matches\/new"\)/);
  assert.match(recordPage, /href="\/matches\/new"/);
  assert.match(recordPage, /Catat Hasil/);
  // Tidak ada lagi label ranked/unranked: semua hasil host dihitung ke MPR.
  assert.doesNotMatch(recordPage, /MatchRankBadge/);
});

test("rute skor Mexicano memakai idempotency key dan menerima rematch", () => {
  assert.match(hostMatchRoute, /source === "mexicano"/);
  assert.match(hostMatchRoute, /sourceId/);
  assert.match(hostRecordService, /const sourceDuplicate = sourceId/);
  assert.match(hostRecordService, /const blockedSubmission = isMexicano \? sourceDuplicate : duplicate/);
  assert.match(hostRecordService, /Semua pemain harus terdaftar di MATCHPOIN/);
});