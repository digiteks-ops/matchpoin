import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  MPR_DEFAULT_INITIAL_RATING,
  MPR_DEFAULT_RATING,
  MPR_INITIAL_RATINGS,
  MPR_STARTING_RATING,
  mprInitialRating,
  mprStartingRating,
} from "../../src/lib/rating/mpr-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const migration = await read("supabase/migrations/00069_mpr_elo.sql");
const migrationV5 = await read("supabase/migrations/00070_mpr_initial_rating_v5.sql");
const registerPage = await read("src/app/(auth)/register/page.tsx");
const categoryPage = await read("src/app/(auth)/pilih-kategori/page.tsx");
const playerService = await read("src/lib/services/player-service.ts");
const playerSync = await read("src/lib/services/player-sync.ts");
const profileService = await read("src/lib/supabase/profile-service.ts");
const startingLevelRoute = await read("src/app/api/profile/starting-level/route.ts");

test("rating awal mengikuti kategori, default 1500", () => {
  assert.equal(MPR_STARTING_RATING, 1500);
  assert.equal(MPR_DEFAULT_RATING, 1500);
  assert.equal(MPR_DEFAULT_INITIAL_RATING, 1500);
  assert.deepEqual(MPR_INITIAL_RATINGS, {
    novice: 1500,
    beginner: 2500,
    intermediate: 3500,
    "upper-intermediate": 3750,
    advanced: 4000,
  });
  for (const [level, rating] of Object.entries(MPR_INITIAL_RATINGS)) {
    assert.equal(mprInitialRating(level), rating, level);
    assert.equal(mprStartingRating(level), rating, level);
  }
  // Nilai lama dipetakan ke kategori terbaru.
  assert.equal(mprInitialRating("newbie"), 1500);
  assert.equal(mprInitialRating("low-intermediate"), 3500);
  assert.equal(mprInitialRating("competitive"), 4000);
  assert.equal(mprInitialRating("expert"), 4000);
  assert.equal(mprInitialRating(null), 1500);
  assert.equal(mprInitialRating("tidak-dikenal"), 1500);
});

test("migrasi 00069 menetapkan default 1000 dan anchor RLS MPR v4", () => {
  assert.match(migration, /ALTER COLUMN current_rating SET DEFAULT 1000/);
  assert.match(migration, /ALTER COLUMN peak_rating SET DEFAULT 1000/);
  assert.match(migration, /current_rating IN \(1000, 2500, 3250, 3750, 4250, 4750\)/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS initial_rating INTEGER NOT NULL DEFAULT 1000/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS valid_match_count INTEGER NOT NULL DEFAULT 0/);
  assert.match(migration, /CHECK \(current_rating BETWEEN 0 AND 4999\)/);

  // Policy bergantung pada current_rating: harus dilepas sebelum tipe kolom diubah.
  const dropPolicy = migration.indexOf(
    'DROP POLICY IF EXISTS "users can create their own rating" ON public.player_ratings'
  );
  const alterType = migration.indexOf("ALTER COLUMN current_rating TYPE INTEGER");
  assert.ok(dropPolicy >= 0, "DROP POLICY tidak ditemukan");
  assert.ok(alterType >= 0, "ALTER COLUMN TYPE tidak ditemukan");
  assert.ok(dropPolicy < alterType, "policy harus dilepas sebelum ALTER COLUMN TYPE");
});

test("trigger kategori awal memetakan level ke anchor MPR terbaru", () => {
  const fn = migrationV5.match(
    /CREATE OR REPLACE FUNCTION public\.apply_dtr_starting_rating\(\)[\s\S]*?\n\$\$;/
  )?.[0];
  assert.ok(fn, "fungsi trigger tidak ditemukan");
  assert.match(fn, /WHEN 'novice' THEN 1500/);
  assert.match(fn, /WHEN 'newbie' THEN 1500/);
  assert.match(fn, /WHEN 'beginner' THEN 2500/);
  assert.match(fn, /WHEN 'low-intermediate' THEN 3500/);
  assert.match(fn, /WHEN 'intermediate' THEN 3500/);
  assert.match(fn, /WHEN 'upper-intermediate' THEN 3750/);
  assert.match(fn, /WHEN 'advanced' THEN 4000/);
  assert.match(fn, /WHEN 'competitive' THEN 4000/);
  assert.match(fn, /WHEN 'expert' THEN 4000/);
  assert.match(fn, /SET current_rating = v_start/);
  assert.match(fn, /AND matches_played = 0/);
  assert.match(fn, /AND starting_rating_set_at IS NULL/);
});

test("trigger pendaftaran memakai rating awal baru", () => {
  const fn = migrationV5.match(
    /CREATE OR REPLACE FUNCTION public\.handle_new_user\(\)[\s\S]*?\n\$\$;/
  )?.[0];
  assert.ok(fn, "fungsi handle_new_user tidak ditemukan");
  assert.match(fn, /WHEN 'novice' THEN 1500/);
  assert.match(fn, /WHEN 'beginner' THEN 2500/);
  assert.match(fn, /WHEN 'intermediate' THEN 3500/);
  assert.match(fn, /WHEN 'advanced' THEN 4000/);
  assert.match(fn, /ELSE 1500/);
});

test("form pendaftaran menanyakan kategori dan mengirim anchor awal", () => {
  assert.match(registerPage, /MPR_PLAYER_LEVELS/);
  assert.match(registerPage, /starting_level: level/);
  assert.match(registerPage, /Kategori Awal/);
  assert.match(registerPage, /MPR Awal/);
  // Tidak ada daftar level hardcode yang terpisah dari sumber MPR.
  assert.doesNotMatch(registerPage, /value: "(beginner|intermediate|advanced|expert)"/);
});

test("halaman pilih kategori memakai daftar level MPR yang sama", () => {
  assert.match(categoryPage, /MPR_PLAYER_LEVELS/);
  assert.match(categoryPage, /Pilih Level Bermain Anda/);
  assert.doesNotMatch(categoryPage, /value: "(beginner|intermediate|advanced|expert)"/);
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

test("route kategori awal menerima kategori terbaru + nilai lama", () => {
  for (const level of [
    "novice",
    "beginner",
    "low-intermediate",
    "intermediate",
    "upper-intermediate",
    "advanced",
    "newbie",
    "competitive",
    "expert",
  ]) {
    assert.match(startingLevelRoute, new RegExp(`"${level}"`), level);
  }
  assert.match(startingLevelRoute, /starting_rating_set_at/);
  assert.match(startingLevelRoute, /409/);
  assert.match(startingLevelRoute, /Kategori awal sudah pernah ditetapkan/);
});

test("view publik menampilkan MPR integer skala 0–4.999", () => {
  assert.match(migration, /COALESCE\(r\.current_rating, 1000\) AS current_rating/);
  assert.match(migration, /COALESCE\(r\.initial_rating, 1000\) AS initial_rating/);
  assert.match(migration, /COALESCE\(r\.valid_match_count, 0\) AS valid_match_count/);
  // View tidak boleh menyensor rating dengan show_rating.
  assert.doesNotMatch(migration, /CASE WHEN p\.show_rating THEN/);
});