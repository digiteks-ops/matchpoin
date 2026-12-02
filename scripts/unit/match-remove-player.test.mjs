import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const service = await read("src/lib/services/match-service.ts");
const route = await read("src/app/api/matches/[id]/remove-player/route.ts");
const detail = await read("src/components/matches/match-detail-client.tsx");

test("service menyediakan aksi hapus pemain terdaftar", () => {
  assert.match(service, /export async function removeMatchParticipant/);
  assert.match(service, /const nextStatus = metadata\.status === "confirmed" \? "cancelled" : "rejected"/);
  assert.match(service, /removed_by: organizerUserId/);
  // Baris peserta tidak dihapus dan `left_at` tidak diisi, supaya pemain yang
  // sama bisa mendaftar lagi lewat join_match (indeks unik match_id+user_id).
  assert.match(service, /removed_at: new Date\(\)\.toISOString\(\)/);
  assert.doesNotMatch(
    service,
    /removed_at: new Date\(\)\.toISOString\(\),[\s\S]{0,40}left_at:/
  );
  assert.match(service, /await resyncPlayerCount\(supabase, matchId\)/);
});

test("hapus pemain hanya untuk host dan bukan barisnya sendiri", () => {
  assert.match(service, /const supabase = await assertOrganizer\(matchId, organizerUserId\)/);
  assert.match(service, /if \(participantUserId === organizerUserId\)/);
  assert.match(service, /Penyelenggara tidak dapat dikeluarkan dari pertandingannya sendiri\./);
  assert.match(service, /\.eq\("is_organizer", false\)/);
  assert.match(service, /if \(match\.status !== "open" && match\.status !== "full"\)/);
});

test("slot yang kosong membuka kembali pertandingan yang penuh", () => {
  assert.match(service, /if \(match\.status === "full"\)/);
  assert.match(service, /\.update\(\{ status: "open" \}\)/);
  assert.match(service, /await syncMatchChatMembers\(matchId\)/);
});

test("route hapus pemain memerlukan sesi dan participantUserId", () => {
  assert.match(route, /export async function POST/);
  assert.match(route, /Harus masuk untuk menghapus pemain\./);
  assert.match(route, /participantUserId diperlukan\./);
  assert.match(route, /removeMatchParticipant\(params\.id, user\.id, payload\.participantUserId\)/);
  assert.match(route, /Pemain dihapus dari pertandingan\./);
});

test("tombol hapus pemain tersedia di halaman detail pertandingan", () => {
  assert.match(detail, /const handleRemovePlayer = async/);
  assert.match(detail, /\/api\/matches\/\$\{match\.id\}\/remove-player/);
  assert.match(detail, /const canRemovePlayers = canManageRotation/);
  assert.match(detail, /aria-label=\{`Hapus \$\{participant\.fullName\} dari pertandingan`\}/);
  assert.match(detail, /Hapus \$\{fullName\} dari pertandingan ini\? Slotnya akan terbuka kembali/);
});