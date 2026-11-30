import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  MPR_DEFAULT_RATING,
  MPR_INITIAL_RATINGS,
  MPR_STARTING_RATING,
  mprInitialRating,
  mprStartingRating,
} from "../../src/lib/rating/mpr-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const migration = await read("supabase/migrations/00064_mpr_v3.sql");
const registerPage = await read("src/app/(auth)/register/page.tsx");
const categoryPage = await read("src/app/(auth)/pilih-kategori/page.tsx");
const playerService = await read("src/lib/services/player-service.ts");
const playerSync = await read("src/lib/services/player-sync.ts");
const profileService = await read("src/lib/supabase/profile-service.ts");
const startingLevelRoute = await read("src/app/api/profile/starting-level/route.ts");

test("rating awal mengikuti level pemain, default 3000", () => {
  assert.equal(MPR_STARTING_RATING, 3000);
  assert.equal(MPR_DEFAULT_RATING, 3000);
  assert.deepEqual(
    {
      newbie: MPR_INITIAL_RATINGS.newbie,
      beginner: MPR_INITIAL_RATINGS.beginner,
      intermediate: MPR_INITIAL_RATINGS.intermediate,
      advanced: MPR_INITIAL_RATINGS.advanced,
      competitive: MPR_INITIAL_RATINGS.competitive,
    },
    {
      newbie: 1500,
      beginner: 2500,
      intermediate: 3500,
      advanced: 4500,
      competitive: 5500,
    }
  );
  // Level lama (pre-v3) dipetakan ke Competitive.
  assert.equal(MPR_INITIAL_RATINGS.expert, 5500);
  for (const [level, rating] of Object.entries(MPR_INITIAL_RATINGS)) {
    assert.equal(mprInitialRating(level), rating, level);
    assert.equal(mprStartingRating(level), rating, level);
  }
  assert.equal(mprInitialRating(null), 3000);
  assert.equal(mprInitialRating("tidak-dikenal"), 3000);
});

test("migrasi 00064 menetapkan default 3000 dan anchor RLS MPR v3", () => {
  assert.match(migration, /ALTER COLUMN current_rating SET DEFAULT 3000/);
  assert.match(migration, /ALTER COLUMN peak_rating SET DEFAULT 3000/);
  assert.match(migration, /current_rating IN \(1500, 2500, 3000, 3500, 4500, 5500\)/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS initial_rating INTEGER NOT NULL DEFAULT 3000/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS valid_match_count INTEGER NOT NULL DEFAULT 0/);

  // Policy bergantung pada current_rating: harus dilepas sebelum tipe kolom diubah.
  const dropPolicy = migration.indexOf(
    'DROP POLICY IF EXISTS "users can create their own rating" ON public.player_ratings'
  );
  const alterType = migration.indexOf("ALTER COLUMN current_rating TYPE INTEGER");
  assert.ok(dropPolicy >= 0, "DROP POLICY tidak ditemukan");
  assert.ok(alterType >= 0, "ALTER COLUMN TYPE tidak ditemukan");
  assert.ok(dropPolicy < alterType, "policy harus dilepas sebelum ALTER COLUMN TYPE");
});

test("trigger kategori awal memetakan level ke anchor MPR v3", () => {
  const fn = migration.match(
    /CREATE OR REPLACE FUNCTION public\.apply_dtr_starting_rating\(\)[\s\S]*?\n\$\$;/
  )?.[0];
  assert.ok(fn, "fungsi trigger tidak ditemukan");
  assert.match(fn, /WHEN 'newbie' THEN 1500/);
  assert.match(fn, /WHEN 'beginner' THEN 2500/);
  assert.match(fn, /WHEN 'intermediate' THEN 3500/);
  assert.match(fn, /WHEN 'advanced' THEN 4500/);
  assert.match(fn, /WHEN 'competitive' THEN 5500/);
  assert.match(fn, /WHEN 'expert' THEN 5500/);
  assert.match(fn, /SET current_rating = v_start/);
  assert.match(fn, /AND matches_played = 0/);
  assert.match(fn, /AND starting_rating_set_at IS NULL/);
  // Skala lama 1000 tidak boleh tersisa di trigger.
  assert.doesNotMatch(fn, /SET current_rating = 1000/);
});

test("form pendaftaran menanyakan level dan mengirim jangkar awal", () => {
  assert.match(registerPage, /MPR_PLAYER_LEVELS/);
  assert.match(registerPage, /starting_level: level/);
  assert.match(registerPage, /Level Bermain Saat Ini/);
  // Level hanya jangkar kalibrasi, bukan kategori tampilan.
  assert.match(registerPage, /jangkar awal/);
  // Tidak ada daftar level hardcode yang terpisah dari sumber MPR.
  assert.doesNotMatch(registerPage, /value: "(beginner|intermediate|advanced|expert)"/);
  assert.doesNotMatch(registerPage, /useState<SkillLevel \| null>\(null\)/);
});

test("halaman pilih kategori memakai daftar level MPR yang sama", () => {
  assert.match(categoryPage, /MPR_PLAYER_LEVELS/);
  assert.match(categoryPage, /Pilih Level Bermain Anda/);
  assert.doesNotMatch(categoryPage, /value: "(beginner|intermediate|advanced|expert)"/);
  assert.doesNotMatch(categoryPage, /useState<SkillLevel \| null>\(null\)/);
});

test("kedua jalur player-sync memakai rating awal dari level dan mengunci sekali", () => {
  for (const source of [playerService, playerSync]) {
    assert.match(source, /const startingRating = mprInitialRating\(startingLevel\)/);
    assert.match(source, /initial_rating: startingRating/);
    assert.match(source, /starting_rating_set_at/);
    // Never re-apply once the marker exists.
    assert.match(source, /\.is\("starting_rating_set_at", null\)/);
  }
});

test("profil menyimpan level terkunci tanpa menyetel ulang rating", () => {
  assert.match(profileService, /startingLevelLocked/);
  assert.match(profileService, /starting_rating_set_at/);
  assert.match(
    profileService,
    /const selfAssessedLevel = startingLevelLocked[\s\S]*?: input\.selfAssessedLevel \?\? storedLevel;/
  );
  // Form profil tidak lagi mengirim level: nilai tersimpan harus dipertahankan.
  assert.match(profileService, /const storedLevel = \(existingProfile\?\.self_assessed_level/);
});

test("route kategori awal menerima lima level dan menolak pilihan kedua", () => {
  for (const level of ["newbie", "beginner", "intermediate", "advanced", "competitive"]) {
    assert.match(startingLevelRoute, new RegExp(`"${level}"`), level);
  }
  assert.match(startingLevelRoute, /starting_rating_set_at/);
  assert.match(startingLevelRoute, /409/);
  assert.match(startingLevelRoute, /Kategori awal sudah pernah ditetapkan/);
});

test("view publik menampilkan MPR integer, initial_rating, dan valid_match_count", () => {
  assert.match(migration, /COALESCE\(r\.current_rating, 3000\) AS current_rating/);
  assert.match(migration, /COALESCE\(r\.initial_rating, 3000\) AS initial_rating/);
  assert.match(migration, /COALESCE\(r\.valid_match_count, 0\) AS valid_match_count/);
  // View tidak boleh menyensor rating dengan show_rating.
  assert.doesNotMatch(migration, /CASE WHEN p\.show_rating THEN/);
});
