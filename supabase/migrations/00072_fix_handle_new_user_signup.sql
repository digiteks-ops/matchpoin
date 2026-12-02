-- ============================================================================
-- MATCHPOIN — Migration 00072: Fix handle_new_user signup trigger
--
-- Why:
--   Migration 00070 replaced handle_new_user() and inserted TEXT `starting_level`
--   (including 'novice', 'low-intermediate', 'upper-intermediate') directly into
--   `player_profiles.self_assessed_level` (type `skill_level` enum) without
--   mapping/casting or exception handling, causing all new signups (including
--   referral link signups) to fail with 500 "Database error saving new user".
--
-- Fix:
--   * Map v5 level names to valid `skill_level` enum values and cast safely.
--   * Save `whatsapp_number` into `public.users.phone` (ignoring phone conflicts).
--   * Guard secondary inserts so signup never fails on profile/rating edge cases.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  default_city_id UUID;
  display_name TEXT;
  provider_avatar TEXT;
  profile_email TEXT;
  v_whatsapp TEXT;
  starting_level TEXT;
  mapped_skill_level public.skill_level;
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

  v_whatsapp := NULLIF(
    regexp_replace(COALESCE(NEW.raw_user_meta_data->>'whatsapp_number', ''), '\D', '', 'g'),
    ''
  );
  IF v_whatsapp IS NOT NULL AND v_whatsapp LIKE '0%' THEN
    v_whatsapp := '62' || substr(v_whatsapp, 2);
  END IF;

  starting_level := lower(COALESCE(NEW.raw_user_meta_data->>'starting_level', ''));
  IF starting_level NOT IN (
    'novice', 'beginner', 'intermediate', 'advanced',
    'low-intermediate', 'upper-intermediate',
    'newbie', 'competitive', 'expert'
  ) THEN
    starting_level := NULL;
  END IF;

  mapped_skill_level := CASE starting_level
    WHEN 'novice' THEN 'newbie'::public.skill_level
    WHEN 'newbie' THEN 'newbie'::public.skill_level
    WHEN 'beginner' THEN 'beginner'::public.skill_level
    WHEN 'low-intermediate' THEN 'intermediate'::public.skill_level
    WHEN 'intermediate' THEN 'intermediate'::public.skill_level
    WHEN 'upper-intermediate' THEN 'advanced'::public.skill_level
    WHEN 'advanced' THEN 'advanced'::public.skill_level
    WHEN 'competitive' THEN 'competitive'::public.skill_level
    WHEN 'expert' THEN 'expert'::public.skill_level
    ELSE NULL
  END;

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

  BEGIN
    INSERT INTO public.users (id, email, full_name, avatar_url, phone, city_id, timezone, locale)
    VALUES (NEW.id, NEW.email, display_name, provider_avatar, v_whatsapp, default_city_id, 'Asia/Makassar', 'id')
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    INSERT INTO public.users (id, email, full_name, avatar_url, city_id, timezone, locale)
    VALUES (NEW.id, NEW.email, display_name, provider_avatar, default_city_id, 'Asia/Makassar', 'id')
    ON CONFLICT (id) DO NOTHING;
  END;

  BEGIN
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
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  BEGIN
    INSERT INTO public.player_profiles (user_id, display_name, self_assessed_level, completion_score)
    VALUES (NEW.id, display_name, mapped_skill_level, 40)
    ON CONFLICT (user_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.player_profiles (user_id, display_name, completion_score)
      VALUES (NEW.id, display_name, 40)
      ON CONFLICT (user_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;

  IF to_regclass('public.profiles') IS NOT NULL THEN
    BEGIN
      EXECUTE
        'INSERT INTO public.profiles (id, email, full_name, avatar_url, phone)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING'
        USING NEW.id, profile_email, display_name, provider_avatar, v_whatsapp;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;

  RETURN NEW;
END;
$$;
