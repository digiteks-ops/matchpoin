import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  HOST_ROLES,
  MATCH_GENDERS,
  MATCH_KINDS,
  buildMatchDates,
  defaultOpenSlotsForKind,
  logicalPlayersForKind,
  matchesGender,
  maxOpenSlotsForKind,
  minOpenSlotsForKind,
  minimumPlayersForKind,
  normalizeDaysOfWeek,
  normalizeRepeatOptions,
  pickMatchFinderCandidates,
  validateHostMatchOptions,
} from "../../src/lib/matches/host-match-core.mjs";
import { buildHostOnlyRoster } from "../../src/lib/mysql/match-roster-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("jenis pertandingan host menentukan jumlah pemain dan slot bawaan", () => {
  assert.deepEqual(MATCH_KINDS, ["single", "double", "coaching"]);
  assert.deepEqual(MATCH_GENDERS, ["male", "female", "mixed", "any"]);
  assert.deepEqual(HOST_ROLES, ["host_and_play", "host_only"]);

  assert.equal(logicalPlayersForKind("single"), 2);
  assert.equal(logicalPlayersForKind("double"), 4);
  assert.equal(logicalPlayersForKind("coaching"), 1);

  // Host yang ikut bermain menempati satu slot.
  assert.equal(defaultOpenSlotsForKind("single", "host_and_play"), 1);
  assert.equal(defaultOpenSlotsForKind("double", "host_and_play"), 3);
  // Host yang hanya mengelola membuka seluruh slot pemain.
  assert.equal(defaultOpenSlotsForKind("single", "host_only"), 2);
  assert.equal(defaultOpenSlotsForKind("double", "host_only"), 4);
  assert.equal(defaultOpenSlotsForKind("coaching", "host_only"), 1);

  // Batas minimum pemain: tunggal 2 orang, ganda 4 orang; tanpa batas maksimum.
  assert.equal(minimumPlayersForKind("single"), 2);
  assert.equal(minimumPlayersForKind("double"), 4);
  assert.equal(minOpenSlotsForKind("single", "host_and_play"), 1);
  assert.equal(minOpenSlotsForKind("single", "host_only"), 2);
  assert.equal(minOpenSlotsForKind("double", "host_and_play"), 3);
  assert.equal(minOpenSlotsForKind("double", "host_only"), 4);
});

test("pilihan host divalidasi sebelum pertandingan dibuat", () => {
  const base = validateHostMatchOptions({ matchKind: "double", hostRole: "host_and_play" });
  assert.equal(base.matchKind, "double");
  assert.equal(base.gender, "any");
  assert.equal(base.hostRole, "host_and_play");
  assert.equal(base.openSlots, 3);
  assert.equal(base.isPrivate, false);
  assert.equal(base.matchFinder, false);
  assert.deepEqual(base.repeat, { weekly: false, daysOfWeek: [], occurrences: 1 });

  // Sesi coaching selalu dikelola host sebagai pelatih.
  const coaching = validateHostMatchOptions({
    matchKind: "coaching",
    hostRole: "host_and_play",
  });
  assert.equal(coaching.hostRole, "host_only");
  assert.equal(coaching.openSlots, 1);

  // Slot tidak dibatasi maksimum; hanya minimum pemain inti yang dijaga.
  assert.equal(validateHostMatchOptions({ matchKind: "single", openSlots: 9 }).openSlots, 9);
  assert.equal(validateHostMatchOptions({ matchKind: "double", openSlots: 1 }).openSlots, 3);
  assert.equal(
    validateHostMatchOptions({ matchKind: "double", fixedPartner: true, openSlots: 1 }).openSlots,
    2
  );
  assert.equal(
    validateHostMatchOptions({ matchKind: "double", fixedPartner: true, openSlots: 2 }).format,
    "standard"
  );
  assert.equal(
    validateHostMatchOptions({ matchKind: "double", fixedPartner: true, openSlots: 4 }).format,
    "mexicano"
  );
  assert.equal(
    validateHostMatchOptions({ matchKind: "single", fixedPartner: true, openSlots: 1 }).openSlots,
    1
  );
  assert.equal(validateHostMatchOptions({ matchKind: "single", openSlots: 1 }).format, "standard");
  assert.equal(
    validateHostMatchOptions({ matchKind: "double", format: "mexicano" }).format,
    "mexicano"
  );

  // Fix Partner multi-pasangan: jumlah pemain terkunci mengurangi slot minimum.
  assert.equal(
    validateHostMatchOptions({
      matchKind: "double",
      hostRole: "host_and_play",
      lockedPlayerCount: 3,
      openSlots: 0,
    }).openSlots,
    0
  );
  assert.equal(
    validateHostMatchOptions({
      matchKind: "double",
      hostRole: "host_only",
      lockedPlayerCount: 2,
      openSlots: 0,
    }).openSlots,
    2
  );
  assert.equal(
    validateHostMatchOptions({
      matchKind: "double",
      lockedPlayerCount: 1,
      openSlots: 4,
    }).format,
    "mexicano"
  );

  // Tidak ada batas atas: host bebas membuka slot sesuai kebutuhan.
  assert.equal(validateHostMatchOptions({ matchKind: "single", openSlots: 15 }).openSlots, 15);
  assert.equal(validateHostMatchOptions({ matchKind: "single", openSlots: 16 }).openSlots, 16);
  assert.equal(
    validateHostMatchOptions({ matchKind: "single", hostRole: "host_only", openSlots: 30 }).openSlots,
    30
  );
  assert.equal(maxOpenSlotsForKind("single", "host_and_play"), 15);
  assert.equal(maxOpenSlotsForKind("single", "host_only"), 16);

  assert.throws(() => validateHostMatchOptions({ matchKind: "triple" }), /Jenis pertandingan/);
  assert.throws(() => validateHostMatchOptions({ gender: "robot" }), /Batas gender/);
  assert.throws(() => validateHostMatchOptions({ hostRole: "wasit" }), /Peran host/);
  assert.throws(
    () => validateHostMatchOptions({ minRating: 1400, maxRating: 1000 }),
    /Rekomendasi MPR minimum tidak boleh lebih besar/
  );
  assert.throws(
    () => validateHostMatchOptions({ minRating: -1 }),
    /Rekomendasi MPR minimum harus antara/
  );
  assert.throws(
    () => validateHostMatchOptions({ maxRating: 5000 }),
    /Rekomendasi MPR maksimum harus antara/
  );
});

test("pengulangan jadwal dinormalisasi ke hari tertentu atau mingguan", () => {
  assert.deepEqual(normalizeDaysOfWeek([3, 1, 1, 9, 0, "2"]), [1, 2, 3]);
  assert.deepEqual(normalizeRepeatOptions({ daysOfWeek: [1, 3], occurrences: 6 }), {
    weekly: false,
    daysOfWeek: [1, 3],
    occurrences: 6,
  });
  assert.deepEqual(normalizeRepeatOptions({ weekly: true, occurrences: 3 }), {
    weekly: true,
    daysOfWeek: [],
    occurrences: 3,
  });
  // Tanpa hari dan tanpa mingguan: kembali ke satu pertemuan.
  assert.deepEqual(normalizeRepeatOptions({ occurrences: 8 }), {
    weekly: false,
    daysOfWeek: [],
    occurrences: 1,
  });
  assert.equal(normalizeRepeatOptions({ weekly: true, occurrences: 99 }).occurrences, 52);
});

test("tanggal pertandingan berulang dihitung tanpa pergeseran zona waktu", () => {
  assert.deepEqual(buildMatchDates("2026-12-01", { weekly: true, occurrences: 3 }), [
    "2026-12-01",
    "2026-12-08",
    "2026-12-15",
  ]);
  // 2026-12-01 adalah Selasa; hari yang dipilih Senin & Kamis.
  assert.deepEqual(buildMatchDates("2026-12-01", { daysOfWeek: [1, 4], occurrences: 3 }), [
    "2026-12-01",
    "2026-12-03",
    "2026-12-07",
  ]);
  assert.deepEqual(buildMatchDates("2026-12-01", { weekly: false, occurrences: 1 }), [
    "2026-12-01",
  ]);
  assert.throws(() => buildMatchDates("01-12-2026", { weekly: true, occurrences: 2 }), /Tanggal/);
});

test("batas gender pertandingan disaring di aplikasi", () => {
  assert.equal(matchesGender("any", "male"), true);
  assert.equal(matchesGender("mixed", "female"), true);
  assert.equal(matchesGender("male", "male"), true);
  assert.equal(matchesGender("male", "female"), false);
  assert.equal(matchesGender("female", "female"), true);
  assert.equal(matchesGender("female", "male"), false);
  // Profil tanpa gender tidak lolos batas eksplisit.
  assert.equal(matchesGender("male", null), false);
});

test("Carikan Sparring memilih pemain di dalam rentang MPR dan gender", () => {
  const players = [
    { userId: "a", displayName: "Ani", rating: 1200, gender: "female" },
    { userId: "b", displayName: "Budi", rating: 1300, gender: "male" },
    { userId: "c", displayName: "Cici", rating: 1900, gender: "female" },
    { userId: "d", displayName: "Dodi", rating: 1250, gender: "male" },
    { userId: "e", displayName: "Eka", rating: null, gender: "male" },
  ];

  const all = pickMatchFinderCandidates(players, { minRating: 1000, maxRating: 1500 });
  assert.deepEqual(
    all.map((candidate) => candidate.userId),
    // Titik tengah 1250: Dodi tepat di tengah, lalu Ani dan Budi (sama jauh,
    // diurutkan menurut nama).
    ["d", "a", "b"]
  );

  const female = pickMatchFinderCandidates(players, {
    minRating: 1000,
    maxRating: 1500,
    gender: "female",
  });
  assert.deepEqual(
    female.map((candidate) => candidate.userId),
    ["a"]
  );

  const excluded = pickMatchFinderCandidates(players, {
    minRating: 1000,
    maxRating: 1500,
    excludeUserIds: ["a", "d"],
  });
  assert.deepEqual(
    excluded.map((candidate) => candidate.userId),
    ["b"]
  );

  // Batas per pengiriman tetap maksimal 50 undangan.
  const many = Array.from({ length: 80 }, (_, index) => ({
    userId: `p${index}`,
    displayName: `Pemain ${index}`,
    rating: 1000 + index,
    gender: "male",
  }));
  assert.equal(pickMatchFinderCandidates(many, { limit: 999 }).length, 50);
});

test("roster host-only tidak menyertakan baris penyelenggara", () => {
  const singles = buildHostOnlyRoster({ category: "mens_singles" });
  assert.equal(singles.currentPlayers, 0);
  assert.equal(singles.status, "open");
  assert.equal(singles.matchType, "open");
  assert.deepEqual(singles.participants, []);
  // matches.max_players punya batas bawah 2 di database.
  assert.equal(singles.maxPlayers, 2);

  const doubles = buildHostOnlyRoster({ category: "mens_doubles" });
  assert.equal(doubles.maxPlayers, 4);
  assert.throws(
    () => buildHostOnlyRoster({ category: "mens_singles", matchType: "private" }),
    /harus terbuka/
  );
  assert.throws(() => buildHostOnlyRoster({ category: "campuran" }), /Kategori/);
});

test("migrasi 00066 menambah kolom, rangkaian, dan penjaga gender", async () => {
  const sql = await read("supabase/migrations/00066_phase2_host_match_creation.sql");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.match_series/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS match_kind TEXT NOT NULL DEFAULT 'single'/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT 'any'/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS host_role TEXT NOT NULL DEFAULT 'host_and_play'/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS match_finder BOOLEAN NOT NULL DEFAULT FALSE/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES public\.match_series/);
  assert.match(sql, /CHECK \(match_kind IN \('single', 'double', 'coaching'\)\)/);
  assert.match(sql, /CHECK \(gender IN \('male', 'female', 'mixed', 'any'\)\)/);
  assert.match(sql, /CHECK \(host_role IN \('host_and_play', 'host_only'\)\)/);
  assert.match(sql, /CREATE POLICY match_series_insert ON public\.match_series/);
  assert.match(sql, /public\.has_role\(\(select auth\.uid\(\)\), 'host'\)/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.player_matches_gender/);
  assert.match(sql, /CREATE TRIGGER trg_match_participants_gender/);
});

test("migrasi 00067 mengizinkan pemain mengisi slot saat host tidak bermain", async () => {
  const sql = await read("supabase/migrations/00067_phase2_join_match_host_only.sql");
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.join_match\(/);
  assert.match(sql, /COALESCE\(match_kind, 'single'\) AS match_kind/);
  assert.match(sql, /COALESCE\(host_role, 'host_and_play'\) AS host_role/);
  // Host yang hanya mengelola tetap boleh mengisi slot pemain.
  assert.match(sql, /IF v_match\.organizer_id = v_uid AND v_host_role <> 'host_only' THEN/);
  assert.match(sql, /IF v_kind = 'coaching' THEN\s*\n\s*v_logical := 1;/);
  assert.match(sql, /v_open_slots := NULLIF\(v_match\.metadata ->> 'open_slots', ''\)::INTEGER;/);
  assert.match(sql, /v_max := LEAST\(v_logical, v_host_rows \+ v_open_slots\);/);
  // Tanpa baris host, pemain pertama mengisi Tim 1.
  assert.match(sql, /ELSIF v_t1 < 1 THEN\s*\n\s*v_target := 1;/);
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.join_match\(UUID, INTEGER\) FROM PUBLIC, anon;/
  );
});

test("rute pembuatan pertandingan terpadu terbuka untuk pengguna masuk dan memakai aturan bersama", async () => {
  const route = await read("src/app/api/host/matches/create/route.ts");
  assert.match(route, /getSupabaseSession\(\)/);
  assert.match(route, /Masuk untuk membuat pertandingan\./);
  assert.match(route, /validateHostMatchOptions/);
  assert.match(route, /buildMatchDates/);
  assert.match(route, /categoryForHostMatch\(options\.matchKind, options\.gender\)/);
  assert.match(route, /sendMatchFinderInvitations/);
  assert.match(route, /matchKind: options\.matchKind/);
  assert.match(route, /hostRole: options\.hostRole/);
  assert.match(route, /Jenis pertandingan tidak valid\./);
  assert.match(route, /Batas gender pertandingan tidak valid\./);
  assert.match(route, /Peran host tidak valid\./);
  assert.match(route, /matchType: matchTypeForCreate,/);
  assert.match(route, /isPrivate: isPrivateMatch,/);
});

test("layanan pertandingan menyimpan pilihan host dan jadwal berulang", async () => {
  const service = await read("src/lib/services/match-service.ts");
  assert.match(service, /buildHostOnlyRoster\(\{/);
  assert.match(service, /match_kind: matchKind,/);
  assert.match(service, /host_role: hostRole,/);
  assert.match(service, /match_finder: hostOptions\.matchFinder,/);
  assert.match(service, /from\("match_series"\)/);
  assert.match(service, /createSeriesOccurrences/);
  assert.match(service, /function logicalPlayerCap\(/);
  assert.match(service, /Ajakan sparring pribadi mengharuskan host ikut bermain\./);
});

test("Carikan Sparring memakai alur undangan yang sudah ada", async () => {
  const finder = await read("src/lib/services/match-finder-service.ts");
  assert.match(finder, /export async function sendMatchFinderInvitations/);
  assert.match(finder, /pickMatchFinderCandidates/);
  assert.match(finder, /sendMatchInvitations\(\{/);
  assert.match(finder, /MAX_INVITES_PER_SEND/);
  assert.match(finder, /from\("public_players"\)/);
  assert.match(finder, /\.gte\("current_rating", minRating\)/);
  assert.match(finder, /\.lte\("current_rating", maxRating\)/);

  const invite = await read("src/lib/services/match-invite-service.ts");
  assert.match(invite, /matchesGender/);
  assert.match(invite, /Rentang MPR pertandingan tidak valid\./);
});

test("wizard pertandingan mengikuti urutan lima langkah dalam Bahasa Indonesia", async () => {
  const hostWizardReexport = await read("src/app/host/matches/new/HostMatchWizard.tsx");
  assert.match(hostWizardReexport, /MatchWizard as HostMatchWizard/);

  const wizard = await read("src/components/matches/match-wizard.tsx");
  const stepsBlock = wizard.match(/const STEPS = \[[\s\S]*?\] as const;/)?.[0];
  assert.ok(stepsBlock, "daftar STEPS tidak ditemukan");
  // Sembilan langkah lama diringkas: komunitas+jenis, mode+pemain,
  // jadwal+lokasi, privasi+MPR+gender, serta pengulangan+peran host.
  const steps = [
    "Format",
    "Mode & Pemain",
    "Jadwal & Lokasi",
    "Peserta",
    "Pengulangan",
  ];
  let cursor = -1;
  for (const step of steps) {
    const index = stepsBlock.indexOf(`title: "${step}"`);
    assert.ok(index > cursor, `langkah "${step}" harus muncul berurutan di STEPS`);
    cursor = index;
  }
  assert.equal((stepsBlock.match(/title: "/g) ?? []).length, 5);
  assert.doesNotMatch(stepsBlock, /Slot & Pemain/);
  assert.match(stepsBlock, /hint: "Open Match \/ Ajak Sparring, slot & pemain"/);

  // Jumlah slot diketik manual di langkah Mode & Pemain.
  assert.match(wizard, /id="openSlots"[\s\S]{0,400}inputMode="numeric"/);
  assert.match(wizard, /setOpenSlots\(event\.target\.value\.replace\(\/\\D\/g, ""\)\)/);
  // Mode Ajak Sparring tidak meminta jumlah slot karena sudah otomatis 1v1 / 2v2.
  assert.match(wizard, /Slot otomatis:/);
  assert.match(wizard, /Mode\s+Ajak Sparring tidak perlu mengisi jumlah slot\./);
  // Pemain dipilih lewat pencarian ketik, bukan <select>.
  assert.match(wizard, /import \{ PlayerPicker, type PlayerOption \} from "@\/components\/matches\/player-picker"/);

  assert.match(wizard, /fetch\("\/api\/host\/matches\/create"/);
  assert.match(wizard, /MATCH_KIND_LABELS\[matchKind\]/);
  assert.match(wizard, /HOST_ROLE_LABELS\[hostRole\]/);
  assert.match(wizard, /MATCH_GENDER_LABELS\[gender\]/);
  assert.match(wizard, /REPEAT_DAY_LABELS/);
  assert.match(wizard, /Carikan Sparring/);
  assert.match(wizard, /setHostRole\("host_only"\)/);
  assert.match(wizard, /Jam selesai harus setelah jam mulai\./);
  assert.match(wizard, /Rekomendasi MPR minimum tidak boleh lebih besar dari maksimum\./);
  assert.match(wizard, /Open Match/);
  assert.match(wizard, /Ajak Sparring/);
  assert.match(wizard, /Susunan tim \(Admin\)/);
  assert.match(wizard, /Skor akhir \(opsional\)/);

  // Jadwal satu baris: tanggal, jam mulai, jam selesai, durasi.
  assert.match(wizard, /id="durationHours"/);
  assert.match(wizard, /handleStartTimeChange/);
  assert.match(wizard, /handleEndTimeChange/);
  assert.match(wizard, /handleDurationChange/);
  assert.match(wizard, /durationFromTimes/);

  // Lokasi memakai saran Google Maps/OSM, tetap bisa manual.
  assert.match(wizard, /\/api\/locations\/search/);
  assert.match(wizard, /Cari lokasi \(Google Maps\) atau ketik manual/);
  assert.match(wizard, /tetap ketik nama lapangan/);
  assert.match(wizard, /selectLocationSuggestion/);

  // Open Match selalu Mexicano; pilihan Standar dihapus karena Tantang sudah ada.
  assert.match(
    wizard,
    /const effectiveFormat: MatchFormat =\s*isChallengeMatch \|\| isAdmin \? "standard" : "mexicano"/
  );
  assert.doesNotMatch(wizard, /label: "Standar"/);
  assert.match(wizard, /Format Mexicano otomatis\./);
  assert.match(wizard, /format: effectiveFormat/);
  // Peran host pindah ke langkah Format (langkah 1), bukan lagi di langkah
  // Mode & Pemain.
  assert.match(wizard, /Host Ikut Bermain\?/);
  assert.doesNotMatch(wizard, /toggleFixedPartner/);
  // Open Match ganda punya pilihan format: Mexicano Biasa atau Mexicano Fix
  // Partner. Pasangan Fix Partner TIDAK dikunci saat pembuatan; host
  // mengelolanya di halaman pertandingan setelah match dibuat.
  assert.match(wizard, /label: "Mexicano Biasa"/);
  assert.match(wizard, /label: "Mexicano Fix Partner"/);
  assert.match(wizard, /changeOpenMatchFormat/);
  assert.doesNotMatch(wizard, /updateFixedPair/);
  assert.doesNotMatch(wizard, /removeFixedPair/);
  assert.doesNotMatch(wizard, /fixedPairs/);
  // Wizard tidak lagi mengirim pasangan saat pembuatan match.
  assert.doesNotMatch(wizard, /fixedPartnerPairs/);
  assert.doesNotMatch(wizard, /fixedPartner: isFixedPartnerActive/);
  // Petunjuk mengarahkan host ke kartu Pasangan Tetap di halaman pertandingan.
  assert.match(wizard, /halaman pertandingan/);
  assert.match(wizard, /Mexicano Fix Partner\./);
});

test("pencarian lokasi memakai Google Maps bila tersedia dan tetap bisa manual", async () => {
  const route = await read("src/app/api/locations/search/route.ts");
  assert.match(route, /GOOGLE_MAPS_API_KEY/);
  assert.match(route, /maps\.googleapis\.com\/maps\/api\/place\/autocomplete/);
  assert.match(route, /nominatim\.openstreetmap\.org/);
  assert.match(route, /suggestions: \[\]/);
  assert.match(route, /AbortSignal\.timeout/);
});

test("halaman Buat Pertandingan host memuat komunitas dan tetap menawarkan Mexicano", async () => {
  const page = await read("src/app/host/matches/new/page.tsx");
  assert.match(page, /requirePageHost\("\/host\/matches\/new"\)/);
  assert.match(page, /listHostCommunities\(hostId\)/);
  assert.match(page, /<HostMatchWizard/);
  assert.match(page, /href="\/host\/matches\/mexicano"/);
  assert.match(page, /href="\/host\/matches\/record"/);
  assert.match(page, /Hanya host komunitas yang dapat membuat pertandingan/);
});

test("pemain biasa dapat membuat pertandingan terbuka selama coaching belum dirilis", async () => {
  const route = await read("src/app/api/matches/create/route.ts");
  // Rute pemain tidak lagi dibatasi role host.
  assert.match(route, /Masuk untuk membuat pertandingan/);
  assert.doesNotMatch(route, /Hanya host komunitas yang dapat membuat pertandingan/);
  assert.doesNotMatch(route, /!hasRole\(roles, 'host'\)/);
  // Sesi coaching dikunci sampai fitur siap.
  assert.match(route, /if \(payload\.matchKind === 'coaching'\)/);
  assert.match(route, /Sesi coaching segera hadir\./);

  const service = await read("src/lib/services/match-service.ts");
  assert.match(service, /if \(matchKind === "coaching"\) \{\s*\n\s*throw new Error\("Sesi coaching segera hadir\."\);/);

  const page = await read("src/app/matches/new/page.tsx");
  assert.match(page, /<MatchWizard/);
  assert.match(page, /listHostCommunities\(user\.id\)/);
  assert.doesNotMatch(page, /Hanya Host yang Dapat Membuat Pertandingan/);
  assert.doesNotMatch(page, /canCreate = hasRole\(roles, "host"\)/);

  // Wizard bersama menandai coaching sebagai "Segera Hadir" dan tidak bisa dipilih.
  const wizard = await read("src/components/matches/match-wizard.tsx");
  assert.match(wizard, /comingSoon: true/);
  assert.match(wizard, /Segera Hadir/);
  assert.match(wizard, /disabled=\{locked\}/);
  assert.match(wizard, /Sesi coaching sedang disiapkan/);
  assert.match(wizard, /disabled=\{!canAttachCommunity\}/);

  // Server hanya mengizinkan host komunitas untuk memasang komunitas.
  assert.match(service, /Hanya host komunitas yang dapat memasang komunitas pada pertandingan\./);
});
