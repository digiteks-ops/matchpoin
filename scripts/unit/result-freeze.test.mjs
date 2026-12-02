import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const ratingService = await read("src/lib/services/rating-service.ts");
const activityService = await read("src/lib/services/match-activity-service.ts");
const hostRecordService = await read("src/lib/services/host-record-service.ts");
const matchDetail = await read("src/components/matches/match-detail-client.tsx");

test("hasil menyimpan snapshot nama pemain saat dikirim", () => {
  assert.match(ratingService, /export interface MatchResultTeamSnapshot/);
  assert.match(ratingService, /async function buildResultTeamSnapshot/);
  assert.match(ratingService, /team_snapshot: teamSnapshot/);
  assert.match(ratingService, /snapshot_at: now\.toISOString\(\)/);
  // Edit skor tidak boleh menimpa snapshot nama yang sudah tersimpan.
  assert.match(ratingService, /team_snapshot: existingMeta\.team_snapshot \?\? teamSnapshot/);
  assert.match(hostRecordService, /team_snapshot: teamSnapshot/);
});

test("aktivitas /matches membaca nama dari snapshot hasil", () => {
  assert.match(activityService, /function parseResultSnapshot/);
  assert.match(activityService, /const snapshotPlayers = snapshot/);
  assert.match(activityService, /name: player\.name/);
  // Pemain yang sudah dihapus tetap ikut dibaca dari snapshot.
  assert.match(activityService, /\.\.\.snapshot\.team1, \.\.\.snapshot\.team2/);
});

test("detail laga memakai snapshot agar nama hasil tidak berubah", () => {
  assert.match(matchDetail, /const snapshotTeam1 = result\?\.teamSnapshot\?\.team1/);
  assert.match(matchDetail, /const snapshotTeam2 = result\?\.teamSnapshot\?\.team2/);
  assert.match(matchDetail, /labelFromSnapshot/);
});

test("setelah kirim hasil form menutup otomatis dan menampilkan tanda tersimpan", () => {
  assert.match(matchDetail, /setShowResultForm\(false\)/);
  assert.match(matchDetail, /setResultSaved\(true\)/);
  assert.match(matchDetail, /Hasil tersimpan/);
  assert.match(matchDetail, /role="status"/);
  assert.match(matchDetail, /resultCardRef\.current\?\.scrollIntoView/);
});
