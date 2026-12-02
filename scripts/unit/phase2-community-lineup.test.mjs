import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const service = await read("src/lib/services/match-service.ts");
const route = await read("src/app/api/matches/[id]/lineup/route.ts");
const detail = await read("src/components/matches/match-detail-client.tsx");

test("service menyediakan aksi susun ulang tim", () => {
  assert.match(service, /export async function updateMatchLineup/);
  assert.match(service, /Hanya penyelenggara pertandingan/);
});

test("susunan hanya berubah saat pertandingan masih open/full", () => {
  assert.match(service, /match\.status !== "open" && match\.status !== "full"/);
  assert.match(service, /Susunan pemain tidak dapat diubah pada status pertandingan ini/);
});

test("host tetap di Tim A dan kapasitas tim dijaga", () => {
  assert.match(service, /Host selalu berada di Tim A/);
  assert.match(service, /Maksimal \$\{playersPerTeam\} pemain per tim/);
});

test("hanya peserta terkonfirmasi yang dapat dipindahkan", () => {
  assert.match(service, /Hanya pemain terkonfirmasi yang dapat disusun/);
  assert.match(service, /const confirmedRows = rows\.filter/);
});

test("route PATCH memakai sesi pengguna dan penyelenggara", () => {
  assert.match(route, /export async function PATCH/);
  assert.match(route, /supabase\.auth\.getUser\(\)/);
  assert.match(route, /updateMatchLineup\(params\.id, user\.id, assignments\)/);
});

test("detail pertandingan menampilkan kontrol pindah tim untuk host", () => {
  assert.match(detail, /const canManageLineup/);
  assert.match(detail, /\/api\/matches\/\$\{match\.id\}\/lineup/);
  assert.match(detail, /Host dapat memindahkan pemain antar tim/);
});