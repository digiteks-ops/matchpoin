-- ============================================================================
-- MATCHPOIN — Migration 00069: MPR v4 (Elo murni berbasis menang/kalah)
-- Jalankan di: Supabase Dashboard -> SQL Editor (setelah 00068).
-- Idempoten, tidak menghapus akun/pertandingan/riwayat.
--
-- Rumus:
--   E_A = 1 / (1 + 10 ^ ((R_B - R_A) / 1000))
--   Delta A = ROUND(130 × (S_A - E_A))
--
-- Ringkasan perubahan:
--   1. Enum skill_level: tambah novice, low-intermediate, upper-intermediate.
--   2. player_ratings & rating_history: skala INTEGER 0–4.999.
--   3. Rating awal kategori: Novice 1000, Beginner 2500,
--      Low Intermediate 3250, Intermediate 3750, Upper Intermediate 4250,
--      Advanced 4750. Tanpa kategori = 1000.
--   4. rating_history: kolom engine_config (JSONB) + versi algoritma 4.
--   5. RPC batch/per-pemain memakai clamp 0–4.999 dan versi 4.
--   6. RPC mpr_recalculate_player_history untuk koreksi kronologis per pemain.
--   7. RPC mpr_recalculate_all_players untuk backfill sekali setelah migrasi.
--   8. public_players menampilkan default 1000.
--
-- STRATEGI MIGRASI DATA LAMA (v3 1.000–16.500 -> v4 0–4.999):
--   - Kategori pendaftaran (self_assessed_level) menentukan initial_rating baru.
--   - Pemain tanpa pertandingan: current = peak = initial baru.
--   - Pemain dengan riwayat: current/peak lama dipetakan proporsional per
--     kategori lama ke kategori baru yang setara (urutan tetap terjaga), lalu
--     SELURUH riwayat diputar ulang secara kronologis dengan Elo v4 dari
--     initial_rating baru. Tidak ada data yang dihapus.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Nilai enum skill_level baru (commit dulu sebelum dipakai)
-- ---------------------------------------------------------------------------
ALTER TYPE public.skill_level ADD VALUE IF NOT EXISTS 'novice';
ALTER TYPE public.skill_level ADD VALUE IF NOT EXISTS 'low-intermediate';
ALTER TYPE public.skill_level ADD VALUE IF NOT EXISTS 'upper-intermediate';

COMMIT;

BEGIN;

-- ---------------------------------------------------------------------------
-- 1b. Penanda migrasi data agar pemetaan v3 -> v4 hanya berjalan sekali.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.migration_markers (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Tabel ini hanya dibaca/ditulis oleh migrasi itu sendiri (role postgres,
-- yang melewati RLS). Tidak ada klien yang boleh membacanya, jadi RLS
-- diaktifkan tanpa policy: semua akses selain owner ditolak.
ALTER TABLE public.migration_markers ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- 2. Constraint level: izinkan enam kategori baru + nilai lama.
-- ---------------------------------------------------------------------------
ALTER TABLE public.player_profiles
  DROP CONSTRAINT IF EXISTS player_profiles_self_assessed_level_check;
ALTER TABLE public.player_profiles
  ADD CONSTRAINT player_profiles_self_assessed_level_check
  CHECK (
    self_assessed_level IS NULL
    OR self_assessed_level IN (
      'novice', 'beginner', 'low-intermediate', 'intermediate',
      'upper-intermediate', 'advanced',
      'newbie', 'competitive', 'expert'
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Fungsi bantu pemetaan v3 -> v4 (sementara, dipakai lalu dihapus).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mpr_v3_to_v4(p_rating INTEGER)
RETURNS INTEGER
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN p_rating IS NULL THEN NULL
    WHEN p_rating < 1000 THEN 0
    WHEN p_rating < 2000 THEN
      ROUND((p_rating - 1000)::NUMERIC / 999 * 1999)::INTEGER
    WHEN p_rating < 4000 THEN
      2000 + ROUND((p_rating - 2000)::NUMERIC / 1999 * 999)::INTEGER
    WHEN p_rating < 6000 THEN
      3500 + ROUND((p_rating - 4000)::NUMERIC / 1999 * 499)::INTEGER
    WHEN p_rating < 8000 THEN
      4000 + ROUND((p_rating - 6000)::NUMERIC / 1999 * 499)::INTEGER
    ELSE
      4500 + ROUND((LEAST(p_rating, 16500) - 8000)::NUMERIC / 8500 * 499)::INTEGER
  END;
$$;

-- ---------------------------------------------------------------------------
-- 4. View bergantung pada kolom rating: lepas dulu agar tipe bisa diubah.
-- ---------------------------------------------------------------------------
DROP VIEW IF EXISTS public.public_players;

-- ---------------------------------------------------------------------------
-- 5. player_ratings: skala 0–4.999
-- ---------------------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.player_ratings'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%current_rating%'
           OR pg_get_constraintdef(oid) ILIKE '%peak_rating%'
           OR pg_get_constraintdef(oid) ILIKE '%initial_rating%')
  LOOP
    EXECUTE format('ALTER TABLE public.player_ratings DROP CONSTRAINT %I', r.conname);
  END LOOP;
END
$do$;

DROP POLICY IF EXISTS "users can create their own rating" ON public.player_ratings;

ALTER TABLE public.player_ratings ALTER COLUMN current_rating DROP DEFAULT;
ALTER TABLE public.player_ratings ALTER COLUMN peak_rating DROP DEFAULT;

ALTER TABLE public.player_ratings
  ALTER COLUMN current_rating TYPE INTEGER
    USING ROUND(current_rating)::INTEGER,
  ALTER COLUMN peak_rating TYPE INTEGER
    USING ROUND(peak_rating)::INTEGER;

ALTER TABLE public.player_ratings ALTER COLUMN current_rating SET DEFAULT 1000;
ALTER TABLE public.player_ratings ALTER COLUMN peak_rating SET DEFAULT 1000;

ALTER TABLE public.player_ratings
  ADD COLUMN IF NOT EXISTS initial_rating INTEGER NOT NULL DEFAULT 1000,
  ADD COLUMN IF NOT EXISTS valid_match_count INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.player_ratings ALTER COLUMN initial_rating SET DEFAULT 1000;
ALTER TABLE public.player_ratings ALTER COLUMN valid_match_count SET DEFAULT 0;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE id = '00069_mpr_elo') THEN
    RETURN;
  END IF;

  -- Initial rating baru dari kategori pendaftaran.
  UPDATE public.player_ratings r
  SET initial_rating = CASE lower(COALESCE(p.self_assessed_level::TEXT, ''))
      WHEN 'novice' THEN 1000
      WHEN 'newbie' THEN 1000
      WHEN 'beginner' THEN 2500
      WHEN 'low-intermediate' THEN 3250
      WHEN 'intermediate' THEN 3750
      WHEN 'upper-intermediate' THEN 4250
      WHEN 'advanced' THEN 4750
      WHEN 'competitive' THEN 4750
      WHEN 'expert' THEN 4750
      ELSE 1000
    END,
    updated_at = now()
  FROM public.player_profiles p
  WHERE p.user_id = r.user_id;

  -- Current/peak lama dipetakan. Pemain tanpa laga memakai initial baru.
  -- BARIS YANG SUDAH BVERSI 4 TIDAK dipetakan ulang: nilainya sudah v4,
  -- memetakan lagi akan menduplikasi konversi (mis. 3785 -> 2892).
  UPDATE public.player_ratings r
  SET current_rating = CASE
        WHEN COALESCE(r.matches_played, 0) = 0 THEN r.initial_rating
        WHEN COALESCE(r.rating_algorithm_version, 0) >= 4 THEN r.current_rating
        ELSE public.mpr_v3_to_v4(r.current_rating)
      END,
      peak_rating = GREATEST(
        r.initial_rating,
        CASE
          WHEN COALESCE(r.matches_played, 0) = 0 THEN r.initial_rating
          WHEN COALESCE(r.rating_algorithm_version, 0) >= 4 THEN r.peak_rating
          ELSE public.mpr_v3_to_v4(r.peak_rating)
        END
      ),
      updated_at = now();
END
$do$;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_current_v4') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_current_v4 CHECK (current_rating BETWEEN 0 AND 4999);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_peak_v4') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_peak_v4 CHECK (peak_rating BETWEEN 0 AND 4999);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_initial_v4') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_initial_v4 CHECK (initial_rating BETWEEN 0 AND 4999);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_valid_count') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_valid_count CHECK (valid_match_count >= 0);
  END IF;
END
$do$;

-- ---------------------------------------------------------------------------
-- 6. rating_history: skala 0–4.999 + engine_config
-- ---------------------------------------------------------------------------
ALTER TABLE public.rating_history DROP COLUMN IF EXISTS rating_change;

DO $do$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.rating_history'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%old_rating%'
           OR pg_get_constraintdef(oid) ILIKE '%new_rating%'
           OR pg_get_constraintdef(oid) ILIKE '%opponent_rating%'
           OR pg_get_constraintdef(oid) ILIKE '%performance_rating%')
  LOOP
    EXECUTE format('ALTER TABLE public.rating_history DROP CONSTRAINT %I', r.conname);
  END LOOP;
END
$do$;

ALTER TABLE public.rating_history
  ALTER COLUMN old_rating TYPE INTEGER
    USING ROUND(old_rating)::INTEGER,
  ALTER COLUMN new_rating TYPE INTEGER
    USING ROUND(new_rating)::INTEGER,
  ALTER COLUMN opponent_rating TYPE INTEGER
    USING CASE
      WHEN opponent_rating IS NULL THEN NULL
      ELSE ROUND(opponent_rating)::INTEGER
    END;

ALTER TABLE public.rating_history
  ADD COLUMN rating_change INTEGER GENERATED ALWAYS AS (new_rating - old_rating) STORED;

ALTER TABLE public.rating_history
  ADD COLUMN IF NOT EXISTS match_type TEXT,
  ADD COLUMN IF NOT EXISTS match_date TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS performance_rating INTEGER,
  ADD COLUMN IF NOT EXISTS game_percentage NUMERIC(5,4),
  ADD COLUMN IF NOT EXISTS opponent_reliability_weight NUMERIC(3,2),
  ADD COLUMN IF NOT EXISTS counted BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS exclusion_reason TEXT,
  ADD COLUMN IF NOT EXISTS valid_match_count INTEGER,
  ADD COLUMN IF NOT EXISTS engine_config JSONB NOT NULL DEFAULT '{}'::JSONB;

-- Petakan semua nilai rating lama, lalu kosongkan kolom v3 yang tidak dipakai.
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE id = '00069_mpr_elo') THEN
    RETURN;
  END IF;

  UPDATE public.rating_history
  SET old_rating = public.mpr_v3_to_v4(old_rating),
      new_rating = public.mpr_v3_to_v4(new_rating),
      opponent_rating = public.mpr_v3_to_v4(opponent_rating),
      performance_rating = NULL,
      game_percentage = NULL,
      opponent_reliability_weight = NULL,
      engine_config = jsonb_build_object(
        'algorithmVersion', 4,
        'kFactor', 130,
        'diffScale', 1000,
        'minRating', 0,
        'maxRating', 4999
      );
END
$do$;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_old_v4') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_old_v4 CHECK (old_rating BETWEEN 0 AND 4999);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_new_v4') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_new_v4 CHECK (new_rating BETWEEN 0 AND 4999);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_opponent_v4') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_opponent_v4 CHECK (opponent_rating IS NULL OR opponent_rating BETWEEN 0 AND 4999);
  END IF;
END
$do$;

COMMENT ON COLUMN public.rating_history.performance_rating IS
  'Tidak dipakai MPR v4; dipertahankan untuk kompatibilitas skema.';
COMMENT ON COLUMN public.rating_history.counted IS
  'TRUE bila laga dihitung untuk MPR; FALSE untuk WO/retired/dibatalkan/skor tidak valid/duplikat.';
COMMENT ON COLUMN public.rating_history.exclusion_reason IS
  'Alasan pengecualian: walkover, retired, cancelled, invalid_score, duplicate.';
COMMENT ON COLUMN public.rating_history.engine_config IS
  'Konfigurasi mesin MPR saat baris dibuat (K, skala, versi).';

-- ---------------------------------------------------------------------------
-- 7. RLS: rating awal hanya boleh dibuat dengan salah satu MPR awal v4
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "users can create their own rating" ON public.player_ratings;
CREATE POLICY "users can create their own rating"
  ON public.player_ratings
  FOR INSERT
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND matches_played = 0
    AND current_rating IN (1000, 2500, 3250, 3750, 4250, 4750)
  );

-- ---------------------------------------------------------------------------
-- 8. Trigger level -> rating awal (sekali saja)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_dtr_starting_rating()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_start INTEGER;
BEGIN
  IF NEW.self_assessed_level IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.self_assessed_level IS NOT DISTINCT FROM OLD.self_assessed_level THEN
    RETURN NEW;
  END IF;

  v_start := CASE lower(NEW.self_assessed_level::TEXT)
    WHEN 'novice' THEN 1000
    WHEN 'newbie' THEN 1000
    WHEN 'beginner' THEN 2500
    WHEN 'low-intermediate' THEN 3250
    WHEN 'intermediate' THEN 3750
    WHEN 'upper-intermediate' THEN 4250
    WHEN 'advanced' THEN 4750
    WHEN 'competitive' THEN 4750
    WHEN 'expert' THEN 4750
    ELSE NULL
  END;

  IF v_start IS NULL THEN
    RETURN NEW;
  END IF;

  UPDATE public.player_ratings
  SET current_rating = v_start,
      peak_rating = GREATEST(peak_rating, v_start),
      initial_rating = v_start,
      starting_rating_set_at = now(),
      updated_at = now()
  WHERE user_id = NEW.user_id
    AND matches_played = 0
    AND starting_rating_set_at IS NULL;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 9. Pendaftaran: level awal MPR v4
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  default_city_id UUID;
  display_name TEXT;
  provider_avatar TEXT;
  profile_email TEXT;
  starting_level TEXT;
  starting_rating INTEGER;
BEGIN
  SELECT id INTO default_city_id FROM public.cities WHERE name = 'Makassar' LIMIT 1;

  display_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    split_part(COALESCE(NEW.email, ''), '@', 1),
    'Pemain'
  );

  provider_avatar := COALESCE(
    NEW.raw_user_meta_data->>'avatar_url',
    NEW.raw_user_meta_data->>'picture'
  );

  profile_email := COALESCE(
    NULLIF(NEW.email, ''),
    NEW.id::text || '@noemail.matchpoin.local'
  );

  starting_level := lower(COALESCE(NEW.raw_user_meta_data->>'starting_level', ''));
  IF starting_level NOT IN (
    'novice', 'beginner', 'low-intermediate', 'intermediate',
    'upper-intermediate', 'advanced',
    'newbie', 'competitive', 'expert'
  ) THEN
    starting_level := NULL;
  END IF;

  starting_rating := CASE starting_level
    WHEN 'novice' THEN 1000
    WHEN 'newbie' THEN 1000
    WHEN 'beginner' THEN 2500
    WHEN 'low-intermediate' THEN 3250
    WHEN 'intermediate' THEN 3750
    WHEN 'upper-intermediate' THEN 4250
    WHEN 'advanced' THEN 4750
    WHEN 'competitive' THEN 4750
    WHEN 'expert' THEN 4750
    ELSE 1000
  END;

  INSERT INTO public.users (id, email, full_name, avatar_url, city_id, timezone, locale)
  VALUES (NEW.id, NEW.email, display_name, provider_avatar, default_city_id, 'Asia/Makassar', 'id')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.player_ratings (
    user_id, current_rating, peak_rating, initial_rating,
    matches_played, wins, losses, draws, valid_match_count,
    starting_rating_set_at
  )
  VALUES (
    NEW.id, starting_rating, starting_rating, starting_rating,
    0, 0, 0, 0, 0,
    CASE WHEN starting_level IS NULL THEN NULL ELSE now() END
  )
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.player_profiles (user_id, display_name, self_assessed_level, completion_score)
  VALUES (NEW.id, display_name, starting_level, 40)
  ON CONFLICT (user_id) DO NOTHING;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    EXECUTE
      'INSERT INTO public.profiles (id, email, full_name, avatar_url)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO NOTHING'
      USING NEW.id, profile_email, display_name, provider_avatar;
  END IF;

  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------
-- 10. ensure_user_records: rating awal default MPR v4
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_user_records(
  p_user_id UUID,
  p_email TEXT,
  p_full_name TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_player_role UUID;
BEGIN
  IF auth.uid() IS NOT NULL AND p_user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Tidak dapat menyinkronkan akun pemain lain.';
  END IF;

  INSERT INTO public.users (id, email, full_name)
  VALUES (p_user_id, p_email, COALESCE(NULLIF(btrim(p_full_name), ''), split_part(p_email, '@', 1)))
  ON CONFLICT (id) DO UPDATE
    SET email = EXCLUDED.email,
        full_name = COALESCE(public.users.full_name, EXCLUDED.full_name);

  INSERT INTO public.player_profiles (user_id, display_name)
  VALUES (p_user_id, COALESCE(NULLIF(btrim(p_full_name), ''), split_part(p_email, '@', 1)))
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.player_ratings (user_id, current_rating, peak_rating, initial_rating)
  VALUES (p_user_id, 1000, 1000, 1000)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT id INTO v_player_role FROM public.roles WHERE code = 'player';
  IF v_player_role IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id, reason)
    VALUES (p_user_id, v_player_role, 'Default player role')
    ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL DO NOTHING;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 11. join_match: rentang MPR default mengikuti skala baru (0–4.999)
-- ---------------------------------------------------------------------------
DO $do$
DECLARE
  src TEXT;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO src
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'join_match'
  ORDER BY p.oid DESC
  LIMIT 1;

  IF src IS NULL THEN
    RETURN;
  END IF;

  src := replace(src, '''max_rating'', '''')::INTEGER, 16500)', '''max_rating'', '''')::INTEGER, 4999)');
  src := replace(src, '''max_rating'', '''')::INTEGER, 9999)', '''max_rating'', '''')::INTEGER, 4999)');
  src := replace(src, 'COALESCE(current_rating, 1000)::INTEGER', 'COALESCE(current_rating, 1000)::INTEGER');
  src := replace(src, 'COALESCE(current_rating, 3000)::INTEGER', 'COALESCE(current_rating, 1000)::INTEGER');
  src := replace(src, 'v_rating := COALESCE(v_rating, 1000);', 'v_rating := COALESCE(v_rating, 1000);');
  src := replace(src, 'v_rating := COALESCE(v_rating, 3000);', 'v_rating := COALESCE(v_rating, 1000);');
  EXECUTE src;
END
$do$;

-- ---------------------------------------------------------------------------
-- 12. apply_match_rating_change (fallback per pemain) — versi 4
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_match_rating_change(
  p_user_id UUID,
  p_match_id UUID,
  p_old_rating NUMERIC,
  p_new_rating NUMERIC,
  p_rating_change NUMERIC,
  p_change_reason TEXT,
  p_match_result TEXT,
  p_opponent_id UUID,
  p_opponent_rating NUMERIC,
  p_matches_played INTEGER,
  p_wins INTEGER,
  p_losses INTEGER,
  p_draws INTEGER,
  p_peak_rating NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old INTEGER := GREATEST(0, LEAST(4999, ROUND(COALESCE(p_old_rating, 1000))::INTEGER));
  v_new INTEGER := GREATEST(0, LEAST(4999, ROUND(COALESCE(p_new_rating, p_old_rating, 1000))::INTEGER));
  v_peak INTEGER := GREATEST(0, LEAST(4999, ROUND(COALESCE(p_peak_rating, p_new_rating, 1000))::INTEGER));
BEGIN
  INSERT INTO public.rating_history (
    user_id, match_id, old_rating, new_rating, change_reason, match_result,
    opponent_id, opponent_rating, algorithm_version, engine_config
  ) VALUES (
    p_user_id, p_match_id, v_old, v_new, p_change_reason, p_match_result,
    p_opponent_id,
    CASE WHEN p_opponent_rating IS NULL THEN NULL
         ELSE GREATEST(0, LEAST(4999, ROUND(p_opponent_rating)::INTEGER)) END,
    4,
    jsonb_build_object('algorithmVersion', 4, 'kFactor', 130, 'diffScale', 1000, 'minRating', 0, 'maxRating', 4999)
  )
  ON CONFLICT (match_id, user_id) WHERE reversed_at IS NULL DO NOTHING;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.player_ratings
  SET current_rating = v_new,
      peak_rating = GREATEST(peak_rating, v_peak, v_new),
      matches_played = p_matches_played,
      wins = p_wins,
      losses = p_losses,
      draws = p_draws,
      last_match_at = now(),
      last_rating_change_at = now(),
      rating_algorithm_version = 4,
      updated_at = now()
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player rating row not found for %', p_user_id;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 13. apply_match_rating_changes (batch, satu transaksi) — versi 4
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_match_rating_changes(
  p_match_id UUID,
  p_changes JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item JSONB;
  v_applied INTEGER := 0;
  v_user_id UUID;
  v_match_result TEXT;
  v_old INTEGER;
  v_new INTEGER;
  v_peak INTEGER;
  v_valid_count INTEGER;
  v_counted BOOLEAN;
BEGIN
  IF p_match_id IS NULL OR p_changes IS NULL OR jsonb_typeof(p_changes) <> 'array' THEN
    RAISE EXCEPTION 'Perubahan rating tidak valid.';
  END IF;

  -- Idempoten per pertandingan: satu set baris aktif per match.
  IF EXISTS (
    SELECT 1 FROM public.rating_history
    WHERE match_id = p_match_id AND reversed_at IS NULL
  ) THEN
    RETURN 0;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_changes)
  LOOP
    v_user_id := NULLIF(v_item->>'user_id', '')::UUID;
    IF v_user_id IS NULL THEN
      CONTINUE;
    END IF;

    v_match_result := COALESCE(NULLIF(v_item->>'match_result', ''), 'draw');
    v_old := GREATEST(0, LEAST(4999, COALESCE((v_item->>'old_rating')::NUMERIC, 1000)::INTEGER));
    v_new := GREATEST(0, LEAST(4999, COALESCE((v_item->>'new_rating')::NUMERIC, v_old)::INTEGER));
    v_peak := GREATEST(0, LEAST(4999, COALESCE((v_item->>'peak_rating')::NUMERIC, v_new)::INTEGER));
    v_valid_count := NULLIF(v_item->>'valid_match_count', '')::INTEGER;
    v_counted := COALESCE((v_item->>'counted')::BOOLEAN, TRUE);

    INSERT INTO public.rating_history (
      user_id, match_id, old_rating, new_rating, change_reason, match_result,
      opponent_id, opponent_rating, algorithm_version, engine_config, metadata,
      match_type, match_date, performance_rating, game_percentage,
      opponent_reliability_weight, counted, exclusion_reason, valid_match_count
    ) VALUES (
      v_user_id,
      p_match_id,
      v_old,
      v_new,
      COALESCE(NULLIF(v_item->>'change_reason', ''), 'MPR diperbarui.'),
      v_match_result,
      NULLIF(v_item->>'opponent_id', '')::UUID,
      NULLIF(v_item->>'opponent_rating', '')::INTEGER,
      4,
      COALESCE(v_item->'engine_config', jsonb_build_object(
        'algorithmVersion', 4, 'kFactor', 130, 'diffScale', 1000,
        'minRating', 0, 'maxRating', 4999
      )),
      COALESCE(v_item->'metadata', '{}'::JSONB),
      NULLIF(v_item->>'match_type', ''),
      NULLIF(v_item->>'match_date', '')::TIMESTAMPTZ,
      NULL,
      NULL,
      NULL,
      v_counted,
      NULLIF(v_item->>'exclusion_reason', ''),
      v_valid_count
    )
    ON CONFLICT (match_id, user_id) WHERE reversed_at IS NULL DO NOTHING;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    UPDATE public.player_ratings
    SET current_rating = v_new,
        peak_rating = GREATEST(peak_rating, v_peak, v_new),
        valid_match_count = COALESCE(v_valid_count, valid_match_count),
        matches_played = COALESCE(NULLIF(v_item->>'matches_played', '')::INTEGER, matches_played),
        wins = COALESCE(NULLIF(v_item->>'wins', '')::INTEGER, wins),
        losses = COALESCE(NULLIF(v_item->>'losses', '')::INTEGER, losses),
        draws = COALESCE(NULLIF(v_item->>'draws', '')::INTEGER, draws),
        last_match_at = now(),
        last_rating_change_at = now(),
        rating_algorithm_version = 4,
        updated_at = now()
    WHERE user_id = v_user_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Player rating row not found for %', v_user_id;
    END IF;

    v_applied := v_applied + 1;
  END LOOP;

  RETURN v_applied;
END;
$$;

-- ---------------------------------------------------------------------------
-- 14. mpr_set_player_rating — selaraskan player_ratings dengan riwayat aktif
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mpr_set_player_rating(
  p_user_id UUID,
  p_rating INTEGER,
  p_valid_match_count INTEGER DEFAULT 0,
  p_peak_rating INTEGER DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rating INTEGER := GREATEST(0, LEAST(4999, COALESCE(p_rating, 1000)));
  v_matches INTEGER;
  v_wins INTEGER;
  v_losses INTEGER;
  v_draws INTEGER;
BEGIN
  SELECT COUNT(*)::INTEGER,
         COUNT(*) FILTER (WHERE match_result = 'win')::INTEGER,
         COUNT(*) FILTER (WHERE match_result = 'loss')::INTEGER,
         COUNT(*) FILTER (WHERE match_result = 'draw')::INTEGER
    INTO v_matches, v_wins, v_losses, v_draws
  FROM public.rating_history
  WHERE user_id = p_user_id
    AND reversed_at IS NULL;

  UPDATE public.player_ratings
  SET current_rating = v_rating,
      peak_rating = GREATEST(peak_rating, COALESCE(p_peak_rating, 0), v_rating),
      valid_match_count = GREATEST(0, COALESCE(p_valid_match_count, 0)),
      matches_played = COALESCE(v_matches, 0),
      wins = COALESCE(v_wins, 0),
      losses = COALESCE(v_losses, 0),
      draws = COALESCE(v_draws, 0),
      last_rating_change_at = now(),
      rating_algorithm_version = 4,
      updated_at = now()
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player rating row not found for %', p_user_id;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 15. mpr_recalculate_player_history — tulis ulang old/new/delta per baris
--     p_entries: [{ id, old_rating, new_rating, valid_match_count }]
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mpr_recalculate_player_history(
  p_user_id UUID,
  p_rating INTEGER,
  p_valid_match_count INTEGER DEFAULT 0,
  p_peak_rating INTEGER DEFAULT NULL,
  p_entries JSONB DEFAULT '[]'::JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item JSONB;
  v_rating INTEGER := GREATEST(0, LEAST(4999, COALESCE(p_rating, 1000)));
  v_matches INTEGER;
  v_wins INTEGER;
  v_losses INTEGER;
  v_draws INTEGER;
BEGIN
  IF p_entries IS NOT NULL AND jsonb_typeof(p_entries) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_entries)
    LOOP
      UPDATE public.rating_history
      SET old_rating = GREATEST(0, LEAST(4999, COALESCE((v_item->>'old_rating')::NUMERIC, 1000)::INTEGER)),
          new_rating = GREATEST(0, LEAST(4999, COALESCE((v_item->>'new_rating')::NUMERIC, 1000)::INTEGER)),
          valid_match_count = NULLIF(v_item->>'valid_match_count', '')::INTEGER,
          algorithm_version = 4,
          engine_config = jsonb_build_object(
            'algorithmVersion', 4, 'kFactor', 130, 'diffScale', 1000,
            'minRating', 0, 'maxRating', 4999
          )
      WHERE id = NULLIF(v_item->>'id', '')::UUID
        AND user_id = p_user_id;
    END LOOP;
  END IF;

  SELECT COUNT(*)::INTEGER,
         COUNT(*) FILTER (WHERE match_result = 'win')::INTEGER,
         COUNT(*) FILTER (WHERE match_result = 'loss')::INTEGER,
         COUNT(*) FILTER (WHERE match_result = 'draw')::INTEGER
    INTO v_matches, v_wins, v_losses, v_draws
  FROM public.rating_history
  WHERE user_id = p_user_id
    AND reversed_at IS NULL;

  UPDATE public.player_ratings
  SET current_rating = v_rating,
      peak_rating = GREATEST(peak_rating, COALESCE(p_peak_rating, 0), v_rating),
      valid_match_count = GREATEST(0, COALESCE(p_valid_match_count, 0)),
      matches_played = COALESCE(v_matches, 0),
      wins = COALESCE(v_wins, 0),
      losses = COALESCE(v_losses, 0),
      draws = COALESCE(v_draws, 0),
      last_rating_change_at = now(),
      rating_algorithm_version = 4,
      updated_at = now()
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player rating row not found for %', p_user_id;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 16. mpr_recalculate_all_players — backfill Elo kronologis semua pemain
--     Hanya service_role/admin yang boleh memanggil.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mpr_recalculate_all_players()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_player RECORD;
  v_row RECORD;
  v_rating INTEGER;
  v_valid INTEGER;
  v_delta INTEGER;
  v_score INTEGER;
  v_expected NUMERIC;
  v_count INTEGER := 0;
BEGIN
  FOR v_player IN
    SELECT user_id, initial_rating
    FROM public.player_ratings
    ORDER BY user_id
  LOOP
    v_rating := GREATEST(0, LEAST(4999, COALESCE(v_player.initial_rating, 1000)));
    v_valid := 0;

    FOR v_row IN
      SELECT id, opponent_rating, match_result, counted
      FROM public.rating_history
      WHERE user_id = v_player.user_id
        AND reversed_at IS NULL
      ORDER BY COALESCE(match_date, created_at) ASC NULLS LAST, created_at ASC, id ASC
    LOOP
      IF v_row.counted IS FALSE OR v_row.opponent_rating IS NULL
         OR v_row.match_result IS NULL
         OR v_row.match_result NOT IN ('win', 'loss') THEN
        UPDATE public.rating_history
        SET old_rating = v_rating,
            new_rating = v_rating,
            valid_match_count = v_valid
        WHERE id = v_row.id;
        CONTINUE;
      END IF;

      v_score := CASE WHEN v_row.match_result = 'win' THEN 1 ELSE 0 END;
      v_expected := 1 / (1 + power(10, (v_row.opponent_rating - v_rating)::NUMERIC / 1000));
      v_delta := ROUND(130 * (v_score - v_expected))::INTEGER;

      UPDATE public.rating_history
      SET old_rating = v_rating,
          new_rating = GREATEST(0, LEAST(4999, v_rating + v_delta)),
          valid_match_count = v_valid + 1,
          algorithm_version = 4,
          engine_config = jsonb_build_object(
            'algorithmVersion', 4, 'kFactor', 130, 'diffScale', 1000,
            'minRating', 0, 'maxRating', 4999
          )
      WHERE id = v_row.id;

      v_rating := GREATEST(0, LEAST(4999, v_rating + v_delta));
      v_valid := v_valid + 1;
    END LOOP;

    PERFORM public.mpr_set_player_rating(v_player.user_id, v_rating, v_valid, v_rating);
    v_count := v_count + 1;
  END LOOP;

  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------------
-- 17. admin_reverse_match_ratings — hanya menandai baris dibatalkan.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reverse_match_ratings(
  p_match_id UUID,
  p_reason TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row RECORD;
  v_reversed INTEGER := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Hanya Admin yang dapat membatalkan rating.';
  END IF;

  FOR v_row IN
    SELECT id
      FROM public.rating_history
     WHERE match_id = p_match_id
       AND reversed_at IS NULL
     FOR UPDATE
  LOOP
    UPDATE public.rating_history
    SET reversed_at = now(),
        reversed_by = v_uid,
        reversal_reason = COALESCE(NULLIF(p_reason, ''), 'Dibatalkan oleh admin')
    WHERE id = v_row.id;

    v_reversed := v_reversed + 1;
  END LOOP;

  RETURN v_reversed;
END;
$$;

-- ---------------------------------------------------------------------------
-- 18. public_players: MPR integer skala 0–4.999
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_players AS
SELECT
  u.id AS user_id,
  COALESCE(p.display_name, u.full_name, 'Pemain MATCHPOIN') AS display_name,
  u.full_name,
  u.avatar_url,
  u.gender,
  u.city_id,
  c.name AS city_name,
  c.province,
  p.bio,
  p.preferred_hand,
  p.backhand,
  p.play_frequency,
  p.preferred_categories,
  p.preferred_times,
  p.self_assessed_level,
  p.playing_since,
  p.completion_score,
  p.allow_invites,
  COALESCE(p.show_rating, TRUE) AS show_rating,
  COALESCE(r.current_rating, 1000) AS current_rating,
  COALESCE(r.peak_rating, 1000) AS peak_rating,
  COALESCE(r.matches_played, 0) AS matches_played,
  COALESCE(r.wins, 0) AS wins,
  COALESCE(r.losses, 0) AS losses,
  COALESCE(r.draws, 0) AS draws,
  COALESCE(r.initial_rating, 1000) AS initial_rating,
  COALESCE(r.valid_match_count, 0) AS valid_match_count,
  p.profile_visibility,
  p.is_verified_player,
  p.last_seen_at,
  p.is_dummy,
  p.updated_at
FROM public.users u
JOIN public.player_profiles p ON p.user_id = u.id
LEFT JOIN public.player_ratings r ON r.user_id = u.id
LEFT JOIN public.cities c ON c.id = u.city_id
WHERE p.is_profile_public = TRUE
  AND p.profile_visibility = 'public'
  AND NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles ro ON ro.id = ur.role_id
    WHERE ur.user_id = u.id
      AND ur.revoked_at IS NULL
      AND ro.code IN ('admin', 'super_admin')
  );

GRANT SELECT ON public.public_players TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 19. Backfill Elo dari riwayat (sekali). Aman dijalankan ulang.
-- ---------------------------------------------------------------------------
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM public.migration_markers WHERE id = '00069_mpr_elo') THEN
    RETURN;
  END IF;

  PERFORM public.mpr_recalculate_all_players();
  INSERT INTO public.migration_markers (id) VALUES ('00069_mpr_elo')
  ON CONFLICT (id) DO NOTHING;
END
$do$;

-- ---------------------------------------------------------------------------
-- 20. Bersihkan fungsi bantu sementara + hak eksekusi
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.mpr_v3_to_v4(INTEGER);

REVOKE ALL ON FUNCTION public.apply_match_rating_change(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, UUID, NUMERIC, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_match_rating_change(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, UUID, NUMERIC, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.apply_match_rating_changes(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_match_rating_changes(UUID, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mpr_set_player_rating(UUID, INTEGER, INTEGER, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mpr_set_player_rating(UUID, INTEGER, INTEGER, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mpr_recalculate_player_history(UUID, INTEGER, INTEGER, INTEGER, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mpr_recalculate_player_history(UUID, INTEGER, INTEGER, INTEGER, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mpr_recalculate_all_players() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mpr_recalculate_all_players() TO service_role;

REVOKE ALL ON FUNCTION public.admin_reverse_match_ratings(UUID, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reverse_match_ratings(UUID, TEXT) TO authenticated, service_role;

COMMIT;
