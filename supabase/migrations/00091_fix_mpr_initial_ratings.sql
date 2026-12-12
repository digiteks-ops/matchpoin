-- ============================================================================
-- 00091 — Rating awal MPR per kategori: satu tabel, tanpa newbie/low-intermediate
-- ============================================================================
-- Masalah (ditemukan 2026-12-09 saat memeriksa akun pemilik):
--   `handle_new_user()` dan `apply_dtr_starting_rating()` di database live masih
--   memakai tabel v4 dari 00069 (Novice 1000, Beginner 2500, Intermediate 3750,
--   Advanced 4750) karena 00088 menulis ulang seluruh fungsi hanya untuk
--   menambahkan cast enum. Aplikasi (mpr-core.mjs, player-service, player-sync,
--   /api/profile/starting-level) memakai tabel v5 dari 00070 (Novice 1500,
--   Beginner 2500, Intermediate 3500, Advanced 4000). Akibatnya pemain yang
--   mendaftar lewat trigger dan pemain yang ratingnya ditulis aplikasi bisa
--   mendapat anchor berbeda untuk kategori yang sama.
--
-- Tabel yang berlaku setelah migrasi ini (sama dengan MPR_INITIAL_RATINGS):
--   Novice 1500, Beginner 2500, Intermediate 3000,
--   Upper Intermediate 3500, Advanced 4000.
--   "newbie" dan "low-intermediate" bukan kategori lagi; nilainya hanya
--   dipetakan untuk baris lama (newbie -> novice, low-intermediate ->
--   intermediate). Default tanpa kategori = 1500 (Novice).
--
-- Perubahan:
--   1. apply_dtr_starting_rating() — tabel anchor baru + alias lama.
--   2. handle_new_user() — tabel anchor baru, normalisasi nama level lama ke
--      lima nilai enum yang sah, cast enum tetap.
--   3. ensure_user_records() — default 1500, bukan 1000.
--   4. Policy "users can create their own rating" — anchor 1500/2500/3000/3500/4000.
--   5. Data lama: level newbie -> novice, low-intermediate -> intermediate;
--      pemain tanpa pertandingan yang anchor-nya masih tabel lama mendapat
--      initial_rating baru (current_rating ikut bila belum pernah bergerak,
--      peak_rating tidak pernah diturunkan). Pemain yang sudah punya
--      pertandingan TIDAK diubah ratingnya.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Trigger level -> rating awal (sekali saja)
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
    WHEN 'novice' THEN 1500
    WHEN 'newbie' THEN 1500
    WHEN 'beginner' THEN 2500
    WHEN 'low-intermediate' THEN 3000
    WHEN 'intermediate' THEN 3000
    WHEN 'upper-intermediate' THEN 3500
    WHEN 'advanced' THEN 4000
    WHEN 'competitive' THEN 4000
    WHEN 'expert' THEN 4000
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
-- 2. Pendaftaran: level awal MPR
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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

  -- Normalisasi nama level lama ke lima kategori yang sah, supaya tidak ada
  -- baris baru dengan level "newbie" atau "low-intermediate".
  starting_level := lower(COALESCE(NEW.raw_user_meta_data->>'starting_level', ''));
  IF starting_level = 'newbie' THEN
    starting_level := 'novice';
  ELSIF starting_level = 'low-intermediate' THEN
    starting_level := 'intermediate';
  ELSIF starting_level IN ('competitive', 'expert') THEN
    starting_level := 'advanced';
  END IF;
  IF starting_level NOT IN (
    'novice', 'beginner', 'intermediate', 'upper-intermediate', 'advanced'
  ) THEN
    starting_level := NULL;
  END IF;

  starting_rating := CASE starting_level
    WHEN 'novice' THEN 1500
    WHEN 'beginner' THEN 2500
    WHEN 'intermediate' THEN 3000
    WHEN 'upper-intermediate' THEN 3500
    WHEN 'advanced' THEN 4000
    ELSE 1500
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
  VALUES (NEW.id, display_name, starting_level::public.skill_level, 40)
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
$function$;

-- ---------------------------------------------------------------------------
-- 3. ensure_user_records: rating awal default 1500 (Novice)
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
  VALUES (p_user_id, 1500, 1500, 1500)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT id INTO v_player_role FROM public.roles WHERE code = 'player';
  IF v_player_role IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role_id, reason)
    VALUES (p_user_id, v_player_role, 'Default player role')
    ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL DO NOTHING;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Policy insert rating awal: anchor harus salah satu dari lima kategori
-- ---------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.player_ratings') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "users can create their own rating" ON public.player_ratings';
    EXECUTE 'CREATE POLICY "users can create their own rating"
             ON public.player_ratings
             FOR INSERT
             WITH CHECK (
               user_id = (select auth.uid())
               AND matches_played = 0
               AND current_rating IN (1500, 2500, 3000, 3500, 4000)
             )';
  END IF;
END
$do$;

-- ---------------------------------------------------------------------------
-- 5. Data lama
-- ---------------------------------------------------------------------------
-- 5a. Level lama -> kategori yang sah.
UPDATE public.player_profiles
SET self_assessed_level = 'novice'::public.skill_level
WHERE self_assessed_level = 'newbie'::public.skill_level;

UPDATE public.player_profiles
SET self_assessed_level = 'intermediate'::public.skill_level
WHERE self_assessed_level = 'low-intermediate'::public.skill_level;

-- 5b. Pemain tanpa pertandingan yang anchor-nya dibuat dengan tabel lama:
--     initial_rating diganti ke anchor kategorinya. current_rating hanya ikut
--     berubah bila belum pernah bergerak (sama dengan initial_rating lama),
--     dan peak_rating tidak pernah diturunkan. Pemain yang sudah punya
--     pertandingan tidak disentuh karena ratingnya adalah hasil riwayat, bukan
--     anchor. Pemain tanpa kategori (mis. mendaftar lewat OAuth lalu tidak
--     memilih) juga dibiarkan; halaman pilih-kategori yang menetapkannya.
UPDATE public.player_ratings r
SET initial_rating = v.rating,
    current_rating = CASE WHEN r.current_rating = r.initial_rating THEN v.rating ELSE r.current_rating END,
    peak_rating = GREATEST(r.peak_rating, v.rating),
    starting_rating_set_at = COALESCE(r.starting_rating_set_at, now()),
    updated_at = now()
FROM (
  SELECT
    p.user_id,
    CASE lower(p.self_assessed_level::TEXT)
      WHEN 'novice' THEN 1500
      WHEN 'beginner' THEN 2500
      WHEN 'intermediate' THEN 3000
      WHEN 'upper-intermediate' THEN 3500
      WHEN 'advanced' THEN 4000
      ELSE 1500
    END AS rating
  FROM public.player_profiles p
  WHERE p.self_assessed_level IS NOT NULL
) v
WHERE v.user_id = r.user_id
  AND r.matches_played = 0
  AND r.valid_match_count = 0
  AND r.initial_rating <> v.rating;

-- ---------------------------------------------------------------------------
-- 6. Default kolom mengikuti anchor default (Novice 1500)
-- ---------------------------------------------------------------------------
ALTER TABLE public.player_ratings ALTER COLUMN current_rating SET DEFAULT 1500;
ALTER TABLE public.player_ratings ALTER COLUMN peak_rating SET DEFAULT 1500;
ALTER TABLE public.player_ratings ALTER COLUMN initial_rating SET DEFAULT 1500;

-- ---------------------------------------------------------------------------
-- 7. View publik: fallback rating = 1500 (bukan 1000)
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
  COALESCE(r.current_rating, 1500) AS current_rating,
  COALESCE(r.peak_rating, 1500) AS peak_rating,
  COALESCE(r.matches_played, 0) AS matches_played,
  COALESCE(r.wins, 0) AS wins,
  COALESCE(r.losses, 0) AS losses,
  COALESCE(r.draws, 0) AS draws,
  COALESCE(r.initial_rating, 1500) AS initial_rating,
  COALESCE(r.valid_match_count, 0) AS valid_match_count,
  p.profile_visibility,
  p.is_verified_player,
  p.last_seen_at,
  p.is_dummy,
  p.updated_at,
  COALESCE(e.total_exp, 0)::BIGINT AS total_exp
FROM public.users u
JOIN public.player_profiles p ON p.user_id = u.id
LEFT JOIN public.player_ratings r ON r.user_id = u.id
LEFT JOIN public.cities c ON c.id = u.city_id
LEFT JOIN public.player_exp e ON e.user_id = u.id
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

COMMENT ON VIEW public.public_players IS
  'Public player directory. Rating fallback 1500 (Novice) per 00091.';

COMMIT;
