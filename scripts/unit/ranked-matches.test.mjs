import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (relative) => readFile(new URL(relative, root), "utf8");

const migration = await read("supabase/migrations/00055_ranked_matches.sql");
const ratingService = await read("src/lib/services/rating-service.ts");
const mysqlResult = await read("src/lib/mysql/result-service.ts");
const tournamentsPage = await read("src/app/tournaments/page.tsx");
const qualification = await read("src/components/tournaments/league-qualification-leaderboard.tsx");
const detail = await read("src/components/matches/match-detail-client.tsx");
const matchesPage = await read("src/app/matches/page.tsx");
const hostNew = await read("src/app/host/matches/new/page.tsx");
const hostRecord = await read("src/app/host/matches/record/page.tsx");
const scheduler = await read("src/components/matches/mexicano-scheduler.tsx");
const profile = await read("src/app/(protected)/profile/page.tsx");
const history = await read("src/app/(protected)/profile/history/page.tsx");

test("kolom is_ranked tetap ada demi kompatibilitas data", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS is_ranked BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.doesNotMatch(migration, /DROP COLUMN[^;]*is_ranked/i);
});

test("semua pertandingan terkonfirmasi dihitung ke MPR", () => {
  const apply = ratingService.match(
    /export async function applyVerifiedMatchRatings[\s\S]*?\n\}/
  )?.[0];
  assert.ok(apply, "applyVerifiedMatchRatings not found");
  assert.doesNotMatch(apply, /is_ranked/);
  assert.doesNotMatch(apply, /matchIsRanked/);
  assert.doesNotMatch(apply, /casual \(unranked\)/i);
  assert.match(apply, /Walkover \(WO\) tidak mengubah rating MPR\./);
  assert.match(ratingService, /tidak ada lagi ranked\/unranked/i);
});

test("path MySQL lama juga tidak lagi memfilter is_ranked", () => {
  assert.doesNotMatch(mysqlResult, /is_ranked !== true/);
  assert.doesNotMatch(mysqlResult, /casual \(unranked\)/i);
});

test("label dan teks ranked/unranked sudah hilang dari UI", () => {
  const uiFiles = {
    "tournaments": tournamentsPage,
    "qualification": qualification,
    "match detail": detail,
    "matches": matchesPage,
    "host new": hostNew,
    "host record": hostRecord,
    "mexicano scheduler": scheduler,
    "profile": profile,
    "history": history,
  };

  for (const [name, content] of Object.entries(uiFiles)) {
    assert.doesNotMatch(content, /MatchRankBadge/, `${name} masih memakai MatchRankBadge`);
    assert.doesNotMatch(content, /\bRanked\b/, `${name} masih menampilkan teks Ranked`);
    assert.doesNotMatch(content, /\bUnranked\b/, `${name} masih menampilkan teks Unranked`);
  }
});

test("kalimat syarat MAIN EVENT berbasis ranked match sudah dihapus", () => {
  assert.doesNotMatch(
    tournamentsPage,
    /Pemain yang berhak mengikuti turnamen MAIN EVENT adalah yang aktif bermain ranked/i
  );
  assert.doesNotMatch(tournamentsPage, /Ranked Match hanya dihitung/i);
});