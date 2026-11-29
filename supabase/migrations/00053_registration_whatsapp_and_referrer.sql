-- ============================================================================
-- MATCHPOIN — Migration 00053: registration WhatsApp + host referral owner
-- Run in: Supabase Dashboard -> SQL Editor (after 00052).
-- Idempotent and safe to re-run.
--
-- Adds:
--   * handle_new_user reads `whatsapp_number` from signup metadata and stores
--     it in public.users.phone (formatted as 628...).
--   * community_referrals.referrer_id records the host whose link was used,
--     not just the community. Existing rows are backfilled from the community
--     owner.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. WhatsApp number on every account
-- ---------------------------------------------------------------------------

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS phone TEXT;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_city_id UUID;
  v_display_name TEXT;
  v_avatar TEXT;
  v_email TEXT;
  v_level TEXT;
  v_rating NUMERIC := 1000;
  v_whatsapp TEXT;
BEGIN
  v_display_name := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data->>'full_name'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data->>'name'), ''),
    NULLIF(btrim(split_part(COALESCE(NEW.email, ''), '@', 1)), ''),
    'Pemain'
  );
  -- display_name adalah VARCHAR(50): potong agar tidak melanggar batas kolom.
  v_display_name := left(v_display_name, 50);

  v_avatar := NULLIF(
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', NEW.raw_user_meta_data->>'picture'),
    ''
  );

  v_email := COALESCE(NULLIF(NEW.email, ''), NEW.id::text || '@noemail.matchpoin.local');

  -- Nomor WhatsApp wajib di formulir pendaftaran. Normalisasi ke 628... agar
  -- notifikasi dan tautan wa.me konsisten. Nomor tidak sah tidak disimpan.
  v_whatsapp := COALESCE(
    NULLIF(btrim(NEW.raw_user_meta_data->>'whatsapp_number'), ''),
    NULLIF(btrim(NEW.raw_user_meta_data->>'phone'), '')
  );
  IF v_whatsapp IS NOT NULL THEN
    v_whatsapp := regexp_replace(v_whatsapp, '[^0-9]', '', 'g');
    IF v_whatsapp LIKE '0%' THEN
      v_whatsapp := '62' || substr(v_whatsapp, 2);
    ELSIF v_whatsapp LIKE '8%' THEN
      v_whatsapp := '62' || v_whatsapp;
    ELSIF v_whatsapp LIKE '620%' THEN
      v_whatsapp := '62' || substr(v_whatsapp, 4);
    END IF;
    IF v_whatsapp !~ '^62(8[1-9][0-9]{6,11})$' THEN
      v_whatsapp := NULL;
    END IF;
  END IF;

  v_level := lower(COALESCE(NEW.raw_user_meta_data->>'starting_level', ''));
  IF v_level NOT IN ('beginner', 'intermediate', 'advanced', 'expert') THEN
    v_level := NULL;
  END IF;

  BEGIN
    SELECT id INTO v_city_id FROM public.cities WHERE name = 'Makassar' LIMIT 1;
  EXCEPTION WHEN OTHERS THEN
    v_city_id := NULL;
  END;

  -- 1) public.users
  BEGIN
    INSERT INTO public.users (id, email, full_name, avatar_url, phone, city_id, timezone, locale)
    VALUES (NEW.id, NEW.email, v_display_name, v_avatar, v_whatsapp, v_city_id, 'Asia/Makassar', 'id')
    ON CONFLICT (id) DO NOTHING;
  EXCEPTION WHEN unique_violation THEN
    BEGIN
      INSERT INTO public.users (id, email, full_name, avatar_url, phone, city_id, timezone, locale)
      VALUES (NEW.id, NULL, v_display_name, v_avatar, v_whatsapp, v_city_id, 'Asia/Makassar', 'id')
      ON CONFLICT (id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  WHEN OTHERS THEN
    NULL;
  END;

  -- 2) player_ratings (dibuat lebih dulu agar trigger kategori menemukan baris
  --    yang belum terkunci) --------------------------------------------------
  BEGIN
    INSERT INTO public.player_ratings (
      user_id, current_rating, peak_rating, matches_played, wins, losses, draws,
      starting_rating_set_at
    )
    VALUES (
      NEW.id, v_rating, v_rating, 0, 0, 0, 0,
      CASE WHEN v_level IS NULL THEN NULL ELSE now() END
    )
    ON CONFLICT (user_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 3) player_profiles ------------------------------------------------------
  BEGIN
    INSERT INTO public.player_profiles (user_id, display_name, self_assessed_level, completion_score)
    VALUES (NEW.id, v_display_name, v_level::public.skill_level, 40)
    ON CONFLICT (user_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.player_profiles (user_id, display_name, completion_score)
      VALUES (NEW.id, v_display_name, 40)
      ON CONFLICT (user_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END;

  -- 4) public.profiles (tabel lama; hanya bila memang ada) ------------------
  IF to_regclass('public.profiles') IS NOT NULL THEN
    BEGIN
      EXECUTE
        'INSERT INTO public.profiles (id, email, full_name, avatar_url, phone, whatsapp_number)
         VALUES ($1, $2, $3, $4, $5, $5)
         ON CONFLICT (id) DO NOTHING'
        USING NEW.id, v_email, v_display_name, v_avatar, v_whatsapp;
    EXCEPTION WHEN OTHERS THEN
      BEGIN
        EXECUTE
          'INSERT INTO public.profiles (id, email, full_name, avatar_url, phone)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (id) DO NOTHING'
          USING NEW.id, v_email, v_display_name, v_avatar, v_whatsapp;
      EXCEPTION WHEN OTHERS THEN
        NULL;
      END;
    END;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ---------------------------------------------------------------------------
-- 2. Referral owner: which host brought the player
-- ---------------------------------------------------------------------------

ALTER TABLE public.community_referrals
  ADD COLUMN IF NOT EXISTS referrer_id UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_community_referrals_referrer
  ON public.community_referrals (referrer_id, created_at DESC);

-- Backfill existing referrals from the community owner so Super Admin can see
-- the host behind old registrations too.
UPDATE public.community_referrals cr
SET referrer_id = c.admin_id
FROM public.communities c
WHERE cr.community_id = c.id
  AND cr.referrer_id IS NULL
  AND c.admin_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.record_community_referral(
  p_user_id UUID,
  p_code TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_code TEXT := upper(regexp_replace(COALESCE(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_community_id UUID;
  v_referrer_id UUID;
BEGIN
  IF p_user_id IS NULL OR length(v_code) < 4 THEN
    RETURN NULL;
  END IF;

  SELECT id, admin_id INTO v_community_id, v_referrer_id
  FROM public.communities
  WHERE upper(referral_code) = v_code
  LIMIT 1;

  IF v_community_id IS NULL THEN
    RETURN NULL;
  END IF;

  INSERT INTO public.community_referrals (
    community_id, user_id, referral_code, referrer_id
  )
  VALUES (v_community_id, p_user_id, v_code, v_referrer_id)
  ON CONFLICT (user_id) DO UPDATE
    SET referrer_id = COALESCE(public.community_referrals.referrer_id, EXCLUDED.referrer_id);

  INSERT INTO public.community_members (community_id, user_id, role)
  VALUES (v_community_id, p_user_id, 'player')
  ON CONFLICT (community_id, user_id) DO NOTHING;

  RETURN v_community_id;
END;
$$;

-- RLS already allows admins (including super_admin) to read every referral row.
-- Recreate the policy so a fresh install of this migration is self-contained.
ALTER TABLE public.community_referrals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS community_referrals_host_read ON public.community_referrals;
CREATE POLICY community_referrals_host_read ON public.community_referrals
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = community_referrals.community_id
        AND c.admin_id = (select auth.uid())
    )
  );