-- ============================================================================
-- 00088 — Fix signup trigger: cast self_assessed_level to skill_level enum
-- ============================================================================
-- Ditemukan saat verifikasi fitur hapus pengguna (2026-12-09): pendaftaran akun
-- baru GAGAL karena `public.player_profiles.self_assessed_level` bertipe enum
-- `skill_level`, sementara `handle_new_user()` memasukkan variabel TEXT tanpa
-- cast. Postgres menolak statement sebelum nilai NULL/non-NULL dievaluasi:
--   ERROR 42804: column "self_assessed_level" is of type skill_level but
--   expression is of type text
--
-- Perbaikan: cast eksplisit `starting_level::public.skill_level`. Nilai yang
-- tidak valid sudah dinormalisasi menjadi NULL sebelumnya, dan seluruh nilai
-- yang lolos validasi ada di enum (beginner, intermediate, advanced, expert,
-- newbie, competitive, novice, low-intermediate, upper-intermediate).
--
-- Fungsi identik dengan versi live; satu-satunya perubahan adalah cast.
-- ============================================================================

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