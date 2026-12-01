-- 00070 — Rating awal MPR v5 dan kategori baru.
--
-- Perubahan:
--   1. Kategori MPR menjadi lima: Novice 0–1.999, Beginner 2.000–2.999,
--      Intermediate 3.000–3.499, Upper Intermediate 3.500–3.999,
--      Advanced 4.000–4.999. "Low Intermediate" dihapus; Advanced menjadi
--      kategori teratas.
--   2. Rating awal saat mendaftar:
--        Novice 1500, Beginner 2500, Intermediate 3500, Advanced 4000.
--      Tidak ada pilihan "competitive".
--   3. Akun lama tetap valid: low-intermediate dipetakan ke Intermediate (3500),
--      upper-intermediate ke 3750, newbie ke 1500, dan competitive/expert ke 4000.
--
-- Migrasi ini hanya mengubah fungsi trigger untuk pendaftaran/sinkronisasi baru.
-- Rating pemain yang sudah ada tidak diubah agar riwayat dan MPR saat ini tetap.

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
    WHEN 'low-intermediate' THEN 3500
    WHEN 'intermediate' THEN 3500
    WHEN 'upper-intermediate' THEN 3750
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
-- 2. Pendaftaran: level awal MPR v5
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
    'novice', 'beginner', 'intermediate', 'advanced',
    'low-intermediate', 'upper-intermediate',
    'newbie', 'competitive', 'expert'
  ) THEN
    starting_level := NULL;
  END IF;

  starting_rating := CASE starting_level
    WHEN 'novice' THEN 1500
    WHEN 'newbie' THEN 1500
    WHEN 'beginner' THEN 2500
    WHEN 'low-intermediate' THEN 3500
    WHEN 'intermediate' THEN 3500
    WHEN 'upper-intermediate' THEN 3750
    WHEN 'advanced' THEN 4000
    WHEN 'competitive' THEN 4000
    WHEN 'expert' THEN 4000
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
-- 3. ensure_user_records: rating awal default MPR v5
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
