import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) =>
  readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const ratingService = await read("src/lib/services/rating-service.ts");
const detail = await read("src/components/matches/match-detail-client.tsx");
const submitRoute = await read("src/app/api/matches/[id]/submit-result/route.ts");

test("Tantang Pemain wajib mengisi seluruh slot saat submit skor", () => {
  assert.match(ratingService, /is_challenge/);
  assert.match(ratingService, /const isChallenge = Boolean\(match\.is_challenge\)/);
  assert.match(ratingService, /challengeSlots/);
  assert.match(ratingService, /requiredPlayers = isChallenge \? challengeSlots : minimumPlayers/);
  assert.match(ratingService, /Peserta Tantang Pemain belum lengkap/);
  assert.match(ratingService, /slot penuh/);
});

test("Open Match boleh submit skor tanpa slot penuh selama pemain minimum cukup", () => {
  assert.match(ratingService, /const minimumPlayers = playersPerTeam \* 2/);
  assert.match(ratingService, /format \$\{format\} minimal \$\{requiredPlayers\} pemain/);
  assert.match(detail, /const minimumPlayersPerTeam = isSinglesMatch \? 1 : 2/);
  assert.match(detail, /minimumPlayersPerTeam \* 2/);
  assert.match(detail, /minimal \$\{requiredPlayers\} pemain/);
});

test("validasi klien membedakan Tantang Pemain dan Open Match", () => {
  assert.match(detail, /const isChallengeMatch = Boolean\(match\.isChallenge\)/);
  assert.match(detail, /isChallengeMatch\s*\?\s*Math\.max/);
  assert.match(detail, /Peserta Tantang Pemain belum lengkap/);
  assert.match(detail, /dibutuhkan minimal \$\{requiredPlayersPerTeam\} pemain per tim/);
});

test("hanya verified host yang tidak wajib mengunggah foto saat submit skor", () => {
  assert.match(detail, /const photoRequired = !viewer\.isAdmin && !\(viewer\.isOrganizer && viewer\.isHost\)/);
  assert.match(detail, /photoRequired && photoProofPaths\.length === 0/);
  assert.match(detail, /Opsional untuk host/);
  assert.match(ratingService, /const photoRequired = !asAdmin && !\(match\.organizer_id === userId && isVerifiedHost\)/);
  assert.match(submitRoute, /const isVerifiedHost = hasRole\(roles, "host"\)/);
  assert.match(submitRoute, /const photoRequired = !isAdmin && !\(isOrganizer && isVerifiedHost\)/);
  assert.match(submitRoute, /if \(photoRequired && photoProofPaths\.length === 0/);
});

test("host open match memakai submit per card dan tidak menampilkan card hasil utama", () => {
  assert.match(detail, /\{!\(viewer\.isOrganizer && isRotation\) && \(/);
  assert.match(detail, /<CardTitle className="text-base">Hasil Pertandingan<\/CardTitle>/);
});