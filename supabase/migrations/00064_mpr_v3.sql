-- ============================================================================
-- MATCHPOIN — Migration 00064: MPR v3 (Matchpoin Rating berbasis performa game)
-- Jalankan di: Supabase Dashboard -> SQL Editor (setelah 00063).
-- Idempoten, tidak menghapus akun/pertandingan/riwayat.
--
-- Ringkasan perubahan:
--   1. Nilai enum skill_level baru: newbie, competitive.
--   2. player_ratings: current_rating/peak_rating menjadi INTEGER skala
--      1.000–16.500; kolom baru initial_rating (jangkar kalibrasi) dan
--      valid_match_count.
--   3. rating_history: old/new/opponent rating menjadi INTEGER; kolom v3
--      (match_type, match_date, performance_rating, game_percentage,
--      opponent_reliability_weight, counted, exclusion_reason,
--      valid_match_count). rating_change dipertahankan sebagai generated column.
--   4. Rating awal mengikuti level pendaftaran:
--      newbie 1500, beginner 2500, intermediate 3500, advanced 4500,
--      competitive 5500, tanpa level 3000.
--   5. RPC: apply_match_rating_changes menerima payload MPR v3;
--      mpr_set_player_rating untuk rekalculasi kronologis dari service;
--      admin_reverse_match_ratings hanya menandai baris dibatalkan (service
--      menghitung ulang MPR dari riwayat yang tersisa).
--   6. public_players menampilkan MPR integer + initial_rating/valid_match_count.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Nilai enum skill_level baru
--    (harus di-commit sebelum dipakai di transaksi berikutnya)
-- ---------------------------------------------------------------------------
ALTER TYPE public.skill_level ADD VALUE IF NOT EXISTS 'newbie';
ALTER TYPE public.skill_level ADD VALUE IF NOT EXISTS 'competitive';

COMMIT;

BEGIN;

-- ---------------------------------------------------------------------------
-- 2a. Check constraint level: izinkan nilai enum baru (newbie/competitive).
--    Constraint lama hanya mengizinkan beginner/intermediate/advanced/expert,
--    sehingga registrasi level baru akan ditolak.
-- ---------------------------------------------------------------------------
ALTER TABLE public.player_profiles
  DROP CONSTRAINT IF EXISTS player_profiles_self_assessed_level_check;
ALTER TABLE public.player_profiles
  ADD CONSTRAINT player_profiles_self_assessed_level_check
  CHECK (
    self_assessed_level IS NULL
    OR self_assessed_level IN (
      'newbie', 'beginner', 'intermediate', 'advanced', 'competitive', 'expert'
    )
  );

-- ---------------------------------------------------------------------------
-- 2. View bergantung pada kolom rating: lepas dulu agar tipe bisa diubah.
-- ---------------------------------------------------------------------------
DROP VIEW IF EXISTS public.public_players;

-- ---------------------------------------------------------------------------
-- 3. player_ratings: skala integer 1.000–16.500 + kolom v3
-- ---------------------------------------------------------------------------
DO $do$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT conname FROM pg_constraint
    WHERE conrelid = 'public.player_ratings'::regclass
      AND contype = 'c'
      AND (pg_get_constraintdef(oid) ILIKE '%current_rating%'
           OR pg_get_constraintdef(oid) ILIKE '%peak_rating%')
  LOOP
    EXECUTE format('ALTER TABLE public.player_ratings DROP CONSTRAINT %I', r.conname);
  END LOOP;
END
$do$;

-- Policy INSERT bergantung pada current_rating, sehingga harus dilepas sebelum
-- ALTER COLUMN ... TYPE (PostgreSQL menolak mengubah tipe kolom yang dipakai
-- di definisi policy). Dibuat ulang di bagian 5 dengan anchor MPR v3.
DROP POLICY IF EXISTS "users can create their own rating" ON public.player_ratings;

ALTER TABLE public.player_ratings ALTER COLUMN current_rating DROP DEFAULT;
ALTER TABLE public.player_ratings ALTER COLUMN peak_rating DROP DEFAULT;

ALTER TABLE public.player_ratings
  ALTER COLUMN current_rating TYPE INTEGER
    USING GREATEST(1000, LEAST(16500, ROUND(current_rating)))::INTEGER,
  ALTER COLUMN peak_rating TYPE INTEGER
    USING GREATEST(1000, LEAST(16500, ROUND(peak_rating)))::INTEGER;

ALTER TABLE public.player_ratings ALTER COLUMN current_rating SET DEFAULT 3000;
ALTER TABLE public.player_ratings ALTER COLUMN peak_rating SET DEFAULT 3000;

ALTER TABLE public.player_ratings
  ADD COLUMN IF NOT EXISTS initial_rating INTEGER NOT NULL DEFAULT 3000,
  ADD COLUMN IF NOT EXISTS valid_match_count INTEGER NOT NULL DEFAULT 0;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_current_v3') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_current_v3 CHECK (current_rating BETWEEN 1000 AND 16500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_peak_v3') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_peak_v3 CHECK (peak_rating BETWEEN 1000 AND 16500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_initial_v3') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_initial_v3 CHECK (initial_rating BETWEEN 1000 AND 16500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_player_ratings_valid_count') THEN
    ALTER TABLE public.player_ratings ADD CONSTRAINT chk_player_ratings_valid_count CHECK (valid_match_count >= 0);
  END IF;
END
$do$;

-- Jangkar kalibrasi untuk pemain lama: level yang tersimpan, selain itu 3000.
UPDATE public.player_ratings r
SET initial_rating = CASE p.self_assessed_level::TEXT
    WHEN 'newbie' THEN 1500
    WHEN 'beginner' THEN 2500
    WHEN 'intermediate' THEN 3500
    WHEN 'advanced' THEN 4500
    WHEN 'competitive' THEN 5500
    WHEN 'expert' THEN 5500
    ELSE 3000
  END,
  updated_at = now()
FROM public.player_profiles p
WHERE p.user_id = r.user_id;

-- Hitungan laga valid awal dari riwayat aktif (akan dihitung ulang penuh).
UPDATE public.player_ratings r
SET valid_match_count = COALESCE(sub.cnt, 0)
FROM (
  SELECT user_id, COUNT(*)::INTEGER AS cnt
  FROM public.rating_history
  WHERE reversed_at IS NULL
  GROUP BY user_id
) sub
WHERE sub.user_id = r.user_id;

-- ---------------------------------------------------------------------------
-- 4. rating_history: skala integer + kolom MPR v3
-- ---------------------------------------------------------------------------
-- rating_change adalah generated column dari old/new rating, jadi dilepas
-- sementara sebelum tipe kolom sumbernya diubah.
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
           OR pg_get_constraintdef(oid) ILIKE '%opponent_rating%')
  LOOP
    EXECUTE format('ALTER TABLE public.rating_history DROP CONSTRAINT %I', r.conname);
  END LOOP;
END
$do$;

ALTER TABLE public.rating_history
  ALTER COLUMN old_rating TYPE INTEGER
    USING GREATEST(1000, LEAST(16500, ROUND(old_rating)))::INTEGER,
  ALTER COLUMN new_rating TYPE INTEGER
    USING GREATEST(1000, LEAST(16500, ROUND(new_rating)))::INTEGER,
  ALTER COLUMN opponent_rating TYPE INTEGER
    USING CASE
      WHEN opponent_rating IS NULL THEN NULL
      ELSE GREATEST(1000, LEAST(16500, ROUND(opponent_rating)))::INTEGER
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
  ADD COLUMN IF NOT EXISTS valid_match_count INTEGER;

DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_old_v3') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_old_v3 CHECK (old_rating BETWEEN 1000 AND 16500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_new_v3') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_new_v3 CHECK (new_rating BETWEEN 1000 AND 16500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_opponent_v3') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_opponent_v3 CHECK (opponent_rating IS NULL OR opponent_rating BETWEEN 1000 AND 16500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_performance_v3') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_performance_v3 CHECK (performance_rating IS NULL OR performance_rating BETWEEN 1000 AND 16500);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_pct') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_pct CHECK (game_percentage IS NULL OR (game_percentage >= 0 AND game_percentage <= 1));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_rating_history_weight') THEN
    ALTER TABLE public.rating_history ADD CONSTRAINT chk_rating_history_weight CHECK (opponent_reliability_weight IS NULL OR (opponent_reliability_weight > 0 AND opponent_reliability_weight <= 1));
  END IF;
END
$do$;

-- Tanggal laga untuk bobot recency (12 bulan) dan urutan kronologis.
UPDATE public.rating_history h
SET match_date = (m.match_date + COALESCE(m.start_time, TIME '00:00')) AT TIME ZONE 'Asia/Makassar'
FROM public.matches m
WHERE m.id = h.match_id
  AND h.match_date IS NULL;

CREATE INDEX IF NOT EXISTS idx_rating_history_user_match_date
  ON public.rating_history (user_id, match_date DESC)
  WHERE reversed_at IS NULL;

COMMENT ON COLUMN public.rating_history.performance_rating IS
  'MPR_laga = MPR sisi lawan + (persentase game - 0.5) x 4000.';
COMMENT ON COLUMN public.rating_history.counted IS
  'TRUE bila laga dihitung untuk MPR; FALSE untuk WO/retired/dibatalkan/skor tidak valid/game < 4/gap besar.';
COMMENT ON COLUMN public.rating_history.exclusion_reason IS
  'Alasan pengecualian: walkover, retired, cancelled, invalid_score, min_games, rating_gap.';

-- ---------------------------------------------------------------------------
-- 5. RLS: rating awal hanya boleh dibuat dengan nilai anchor MPR v3
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "users can create their own rating" ON public.player_ratings;
CREATE POLICY "users can create their own rating"
  ON public.player_ratings
  FOR INSERT
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND matches_played = 0
    AND current_rating IN (1500, 2500, 3000, 3500, 4500, 5500)
  );

-- ---------------------------------------------------------------------------
-- 6. Trigger level -> rating awal (sekali saja)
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

  v_start := CASE NEW.self_assessed_level::TEXT
    WHEN 'newbie' THEN 1500
    WHEN 'beginner' THEN 2500
    WHEN 'intermediate' THEN 3500
    WHEN 'advanced' THEN 4500
    WHEN 'competitive' THEN 5500
    WHEN 'expert' THEN 5500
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
-- 7. Pendaftaran: level awal MPR v3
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
  IF starting_level NOT IN ('newbie', 'beginner', 'intermediate', 'advanced', 'competitive', 'expert') THEN
    starting_level := NULL;
  END IF;

  starting_rating := CASE starting_level
    WHEN 'newbie' THEN 1500
    WHEN 'beginner' THEN 2500
    WHEN 'intermediate' THEN 3500
    WHEN 'advanced' THEN 4500
    WHEN 'competitive' THEN 5500
    WHEN 'expert' THEN 5500
    ELSE 3000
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
-- 8. ensure_user_records: rating awal default MPR v3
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
  VALUES (p_user_id, 3000, 3000, 3000)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT id INTO v_player_role FROM public.roles WHERE code = 'player';
  IF v_player_role IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id, reason)
    VALUES (p_user_id, v_player_role, 'Default player role')
    ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL DO NOTHING;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 9. join_match: rentang MPR default mengikuti skala baru (1.000–16.500)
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

  src := replace(src, '''max_rating'', '''')::INTEGER, 9999)', '''max_rating'', '''')::INTEGER, 16500)');
  src := replace(src, 'COALESCE(current_rating, 1000)::INTEGER', 'COALESCE(current_rating, 3000)::INTEGER');
  src := replace(src, 'v_rating := COALESCE(v_rating, 1000);', 'v_rating := COALESCE(v_rating, 3000);');
  EXECUTE src;
END
$do$;

-- ---------------------------------------------------------------------------
-- 10. apply_match_rating_change (fallback per pemain) — versi algoritma 3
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
  v_old INTEGER := GREATEST(1000, LEAST(16500, ROUND(COALESCE(p_old_rating, 3000))::INTEGER));
  v_new INTEGER := GREATEST(1000, LEAST(16500, ROUND(COALESCE(p_new_rating, p_old_rating, 3000))::INTEGER));
  v_peak INTEGER := GREATEST(1000, LEAST(16500, ROUND(COALESCE(p_peak_rating, p_new_rating, 3000))::INTEGER));
BEGIN
  INSERT INTO public.rating_history (
    user_id, match_id, old_rating, new_rating, change_reason, match_result,
    opponent_id, opponent_rating, algorithm_version
  ) VALUES (
    p_user_id, p_match_id, v_old, v_new, p_change_reason, p_match_result,
    p_opponent_id, ROUND(p_opponent_rating)::INTEGER, 3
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
      rating_algorithm_version = 3,
      updated_at = now()
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player rating row not found for %', p_user_id;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 11. apply_match_rating_changes (batch, satu transaksi) — payload MPR v3
--     { user_id, old_rating, new_rating, change_reason, match_result,
--       opponent_id, opponent_rating, matches_played, wins, losses, draws,
--       peak_rating, match_type, match_date, performance_rating,
--       game_percentage, opponent_reliability_weight, counted,
--       exclusion_reason, valid_match_count }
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
    v_old := GREATEST(1000, LEAST(16500, COALESCE((v_item->>'old_rating')::NUMERIC, 3000)::INTEGER));
    v_new := GREATEST(1000, LEAST(16500, COALESCE((v_item->>'new_rating')::NUMERIC, v_old)::INTEGER));
    v_peak := GREATEST(1000, LEAST(16500, COALESCE((v_item->>'peak_rating')::NUMERIC, v_new)::INTEGER));
    v_valid_count := NULLIF(v_item->>'valid_match_count', '')::INTEGER;
    v_counted := COALESCE((v_item->>'counted')::BOOLEAN, TRUE);

    INSERT INTO public.rating_history (
      user_id, match_id, old_rating, new_rating, change_reason, match_result,
      opponent_id, opponent_rating, algorithm_version, metadata,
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
      3,
      COALESCE(v_item->'metadata', '{}'::JSONB),
      NULLIF(v_item->>'match_type', ''),
      NULLIF(v_item->>'match_date', '')::TIMESTAMPTZ,
      NULLIF(v_item->>'performance_rating', '')::INTEGER,
      NULLIF(v_item->>'game_percentage', '')::NUMERIC,
      NULLIF(v_item->>'opponent_reliability_weight', '')::NUMERIC,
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
        rating_algorithm_version = 3,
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
-- 12. mpr_set_player_rating — tulis hasil rekalculasi kronologis dari service
--     (dipakai setelah void/ganti pemenang/edit hasil). Tidak membuat baris
--     rating_history baru; hanya menyelaraskan player_ratings dengan riwayat
--     aktif yang tersisa.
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
  v_rating INTEGER := GREATEST(1000, LEAST(16500, COALESCE(p_rating, 3000)));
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
      rating_algorithm_version = 3,
      updated_at = now()
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player rating row not found for %', p_user_id;
  END IF;
END;
$$;

-- ---------------------------------------------------------------------------
-- 13. admin_reverse_match_ratings — hanya menandai baris dibatalkan.
--     MPR tidak lagi dikembalikan dengan mengurangi delta (MPR adalah rata-rata
--     tertimbang riwayat). Service memanggil mpr_set_player_rating untuk
--     menghitung ulang pemain terkait secara kronologis.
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
-- 14. public_players: MPR integer + kolom kalibrasi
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
  COALESCE(r.current_rating, 3000) AS current_rating,
  COALESCE(r.peak_rating, 3000) AS peak_rating,
  COALESCE(r.matches_played, 0) AS matches_played,
  COALESCE(r.wins, 0) AS wins,
  COALESCE(r.losses, 0) AS losses,
  COALESCE(r.draws, 0) AS draws,
  COALESCE(r.initial_rating, 3000) AS initial_rating,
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
-- 15. Hak eksekusi
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.apply_match_rating_change(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, UUID, NUMERIC, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_match_rating_change(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, UUID, NUMERIC, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.apply_match_rating_changes(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_match_rating_changes(UUID, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.mpr_set_player_rating(UUID, INTEGER, INTEGER, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mpr_set_player_rating(UUID, INTEGER, INTEGER, INTEGER) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_reverse_match_ratings(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reverse_match_ratings(UUID, TEXT) TO authenticated, service_role;

COMMIT;
