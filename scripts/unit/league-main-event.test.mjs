import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { LEAGUE_MAIN_EVENT_SLOTS } from "../../src/lib/tournaments/league-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const leaderboard = await read("src/components/tournaments/league-qualification-leaderboard.tsx");
const tournamentsPage = await read("src/app/tournament/page.tsx");
const matchService = await read("src/lib/services/match-service.ts");
const migration = await read("supabase/migrations/00045_remove_mixed_doubles_league.sql");

test("main event takes the top 8 beginner and top 8 intermediate of every category", () => {
  assert.equal(LEAGUE_MAIN_EVENT_SLOTS, 8);
  assert.match(leaderboard, /QUALIFICATION_SLOTS/);
  assert.match(leaderboard, /selectQualificationSlots/);
  assert.match(leaderboard, /rating tertinggi setiap kategori bisa daftar ke Main Event/);
  assert.match(leaderboard, /pemain single atau/);
  assert.match(leaderboard, /team doubles/);
  // Tidak ada lagi syarat minimal 17 pertandingan.
  assert.doesNotMatch(leaderboard, /matchesPlayed >=/);
  // Filter kategori tunggal/ganda sudah diganti filter kelas.
  assert.doesNotMatch(leaderboard, /entry\.id === category/);
  assert.doesNotMatch(leaderboard, /Single Man<\/Button>/);
});

test("the league rules text is the corrected one", () => {
  assert.match(tournamentsPage, /LEAGUE_MAIN_EVENT_SLOTS/);
  assert.match(tournamentsPage, /ROAD to Main Event/);
  assert.match(tournamentsPage, /Turnamen Tennis Komunitas/);
  assert.match(tournamentsPage, /Season 1 - Makassar/);
  assert.ok(tournamentsPage.includes("Khusus {LEAGUE_MAIN_EVENT_SLOTS} Top Rank Setiap Kategori"));
  assert.ok(
    tournamentsPage.includes("Top {LEAGUE_MAIN_EVENT_SLOTS} Rank Beginner &amp; Intermediate")
  );
  // Salinan lama "8 besar Beginner & 8 besar Intermediate" sudah tidak dipakai.
  assert.doesNotMatch(tournamentsPage, /besar Beginner/);
  assert.doesNotMatch(tournamentsPage, /besar Intermediate/);
  assert.match(tournamentsPage, /Ketentuan Turnamen Tennis Season 1/);
  // Tidak ada lagi syarat 17 pertandingan atau batas kuota.
  assert.doesNotMatch(tournamentsPage, /17 pertandingan/);
  assert.doesNotMatch(tournamentsPage, /Tidak ada batas jumlah peserta/);
  // Kalimat yang diminta dihapus tidak boleh muncul lagi.
  assert.doesNotMatch(tournamentsPage, /Kuota dihitung dari pendaftar berstatus diterima/);
  assert.doesNotMatch(tournamentsPage, /Pendaftaran masuk sebagai pending dan harus disetujui admin/);
  assert.doesNotMatch(tournamentsPage, /Ganda campuran wajib 1 pemain putra \+ 1 pemain putri/);
});

test("leaderboard kualifikasi hanya tampil di /leaderboard", async () => {
  const leaderboardPage = await read("src/app/leaderboard/leaderboard-client.tsx");
  assert.match(leaderboardPage, /LeagueQualificationLeaderboard/);
  // Halaman turnamen tidak lagi memuat leaderboard, peserta, atau pendaftaran.
  assert.doesNotMatch(tournamentsPage, /TournamentLeaderboard/);
  assert.doesNotMatch(tournamentsPage, /TournamentParticipants/);
  assert.doesNotMatch(tournamentsPage, /api\/tournaments\/register/);
  assert.doesNotMatch(tournamentsPage, /Peserta Diterima/);
});

test("match capacity counts confirmed players only, never pending requests", () => {
  // `participants` memuat baris pending/invited; jumlah pemain harus dari roster
  // terkonfirmasi supaya tombol "Ajukan Slot" tidak salah bilang penuh.
  assert.match(matchService, /const confirmedCount = participants\.length > 0/);
  assert.match(matchService, /status === "confirmed"/);
  assert.match(matchService, /const currentPlayers = confirmedCount/);
  assert.doesNotMatch(matchService, /currentPlayers = participants\.length > 0 \? confirmed\.length/);
});

test("migration 00045 removes every stale registration overload first", () => {
  assert.match(migration, /p\.proname = 'register_for_competition'/);
  assert.match(migration, /DROP FUNCTION IF EXISTS %s/);
  // Satu definisi final dengan lima parameter (parameter level dipertahankan).
  assert.match(
    migration,
    /CREATE OR REPLACE FUNCTION public\.register_for_competition\(\s*p_user_id UUID,\s*p_tournament_id UUID,\s*p_partner_user_id UUID DEFAULT NULL,\s*p_playing_experience TEXT DEFAULT NULL,\s*p_eligibility_confirmed BOOLEAN DEFAULT false/s
  );
  // Tanpa batas kuota: pendaftaran hanya ditutup oleh periode & status liga.
  assert.doesNotMatch(migration, /max_participants, 24\)/);
  assert.doesNotMatch(migration, /Kuota kategori ini sudah penuh/);
  // Tidak ada lagi validasi level: kelas liga dibentuk dari MPR.
  assert.doesNotMatch(migration, /v_experience NOT IN/);
  assert.match(migration, /now\(\), NULL, TRUE\)/);
});
test("registration still works when the RPC is missing or has another signature", async () => {
  const route = await read("src/app/api/tournaments/register/route.ts");
  // Fallback memakai aturan yang sama dengan versi MySQL, bukan aturan baru.
  assert.match(route, /evaluateLeagueRegistration\(\{/);
  assert.match(route, /if \(error\) \{[\s\S]*?registerWithoutRpc\(/);
  // Pendaftaran tetap tersimpan sebagai pending dan partner ikut didaftarkan.
  assert.match(route, /status: "pending"/);
  assert.match(route, /entry_role: "partner"/);
  // Error RPC asli tetap dilaporkan bila fallback tidak bisa menangani.
  assert.match(route, /throw new Error\(error\.message\)/);
});

test("registration opens 1 December 2026 everywhere, not just on /league", async () => {
  const { evaluateLeagueRegistration, formatRegistrationOpen } = await import(
    "../../src/lib/mysql/competition-registration-core.mjs"
  );
  const base = {
    tournament: {
      category: "mens_singles",
      status: "registration_open",
      max_participants: 24,
      registration_deadline: "2026-12-31",
      registration_open_at: "2026-12-01",
    },
    userId: "u1",
    partnerUserId: null,
    registeredUserIds: [],
    entryCount: 0,
    eligibilityConfirmed: true,
  };
  // Sebelum tanggal buka: ditolak dengan pesan bertanggal.
  const early = evaluateLeagueRegistration({ ...base, today: "2026-11-24" });
  assert.equal(early.ok, false);
  assert.match(early.message, /1 Desember 2026/);
  // Di dalam periode: lolos.
  for (const today of ["2026-12-01", "2026-12-15", "2026-12-31"]) {
    assert.equal(evaluateLeagueRegistration({ ...base, today }).ok, true, today);
  }
  // Setelah tutup: ditolak.
  const late = evaluateLeagueRegistration({ ...base, today: "2027-01-01" });
  assert.equal(late.ok, false);
  assert.match(late.message, /ditutup/);

  assert.equal(formatRegistrationOpen("2026-12-01"), "1 Desember 2026");

  // Tanggal buka dibaca dari satu sumber di seluruh aplikasi.
  const { LEAGUE_REGISTRATION_OPEN } = await import("../../src/lib/tournaments/league-core.mjs");
  assert.equal(LEAGUE_REGISTRATION_OPEN, "2026-12-01");
  const leaguePage = await read("src/app/tournament/daftar/page.tsx");
  assert.match(leaguePage, /REG_OPEN = LEAGUE_REGISTRATION_OPEN/);
  // RPC juga memeriksa tanggal buka.
  assert.match(migration, /registration_open_at AT TIME ZONE 'Asia\/Makassar'/);
});
