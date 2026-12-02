import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const service = await read("src/lib/services/match-service.ts");
const route = await read("src/app/api/matches/[id]/community-players/route.ts");
const panel = await read("src/components/matches/match-community-add-panel.tsx");
const detail = await read("src/components/matches/match-detail-client.tsx");

test("service menyediakan daftar & aksi tambah pemain komunitas", () => {
  assert.match(service, /export async function listCommunityPlayersForMatch/);
  assert.match(service, /export async function addCommunityPlayersToMatch/);
});

test("hanya anggota komunitas pertandingan yang dapat ditambahkan", () => {
  // Daftar dan aksi sama-sama membaca community_members berstatus approved.
  assert.match(service, /\.from\("community_members"\)/);
  assert.match(service, /\.eq\("community_id", context\.communityId\)/);
  assert.match(service, /\.eq\("status", "approved"\)/);
  assert.match(service, /Hanya anggota komunitas pertandingan ini yang dapat ditambahkan/);
});

test("hanya Open Match yang menerima pemain komunitas", () => {
  assert.match(service, /match\.is_challenge/);
  assert.match(service, /meta\.match_type === "private"/);
  assert.match(service, /Pemain komunitas hanya dapat ditambahkan ke Open Match/);
});

test("kapasitas awal tetap mengikuti slot yang dibuka host", () => {
  // open_slots tetap jadi patokan kapasitas efektif saat pertandingan dibaca.
  assert.match(service, /const openSlotsRaw = Number\(meta\.open_slots\)/);
  assert.match(service, /Math\.max\(logicalPlayers, hostRows \+ openSlotsRaw\)/);
});

test("host boleh menambah pemain melebihi slot awal; kapasitas diperluas", () => {
  // Slot awal hanya patokan: penambahan pemain komunitas tidak lagi ditolak
  // dengan pesan "Slot tersisa ...".
  assert.doesNotMatch(service, /Slot tersisa \$\{remainingSlots\}/);
  assert.match(
    service,
    /const targetCapacity = Math\.max\(context\.capacity, context\.confirmedCount \+ requested\.length\)/
  );
  assert.match(service, /if \(targetCapacity > context\.capacity\) \{/);
  assert.match(service, /max_players: targetCapacity/);
});

test("duplikat, rentang MPR, dan gender tetap dihormati", () => {
  assert.match(service, /context\.activeUserIds\.has\(id\)/);
  assert.match(service, /berada di luar rentang MPR pertandingan/);
  assert.match(service, /matchesGender\(context\.gender, profile\.gender\)/);
});

test("pemain tambahan tersimpan sebagai peserta terkonfirmasi", () => {
  assert.match(service, /status: "confirmed",\s*role: "community_member"/);
  assert.match(service, /await resyncPlayerCount\(supabase, matchId\)/);
  assert.match(service, /finalCount >= targetCapacity \? "full" : "open"/);
});

test("route GET/POST memakai sesi pengguna", () => {
  assert.match(route, /export async function GET/);
  assert.match(route, /export async function POST/);
  assert.match(route, /supabase\.auth\.getUser\(\)/);
  assert.match(route, /listCommunityPlayersForMatch\(params\.id, user\.id\)/);
  assert.match(route, /addCommunityPlayersToMatch\(params\.id, user\.id, selections\)/);
});

test("panel hanya tampil untuk host pada Open Match dengan slot tersisa", () => {
  assert.match(detail, /<MatchCommunityAddPanel/);
  assert.match(detail, /match\.communityId/);
  assert.match(detail, /match\.availableSlots > 0/);
  assert.match(panel, /\/api\/matches\/\$\{matchId\}\/community-players/);
});

test("host memilih Tim A atau Tim B saat menambah pemain ganda", () => {
  assert.match(panel, /playersPerTeam/);
  assert.match(panel, /team1Count/);
  assert.match(panel, /Tim A/);
  assert.match(panel, /Tim B/);
  assert.match(panel, /players: Array\.from\(selected\.entries\(\)\)/);
  assert.match(service, /Tim \$\{preference === 1 \? "A" : "B"\} sudah penuh/);
});
