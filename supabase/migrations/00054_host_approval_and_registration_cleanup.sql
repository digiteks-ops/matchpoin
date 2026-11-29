-- ============================================================================
-- MATCHPOIN — Migration 00054: persetujuan host + pembersihan level pendaftaran
-- Run in: Supabase Dashboard -> SQL Editor (after 00053).
-- Idempotent and safe to re-run.
--
-- Adds:
--   * public.host_applications: pengajuan host baru berstatus pending sampai
--     disetujui Super Admin. Host yang sudah aktif sebelum migrasi ini otomatis
--     dicatat sebagai approved (data lama tidak diubah).
--   * assign_signup_role(): pendaftar Host TIDAK lagi langsung mendapat role
--     host; role host hanya diberikan setelah pengajuan disetujui.
--   * handle_new_user(): berhenti membaca `starting_level` karena pilihan level
--     awal (beginner/intermediate/advanced/expert) sudah dihapus dari
--     pendaftaran. Rating awal tetap 1000 untuk semua pemain baru.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Tabel pengajuan host
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.host_applications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  note TEXT,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_host_applications_user
  ON public.host_applications (user_id);

CREATE INDEX IF NOT EXISTS idx_host_applications_status
  ON public.host_applications (status, requested_at DESC);

ALTER TABLE public.host_applications ENABLE ROW LEVEL SECURITY;

-- Pemain boleh melihat status pengajuannya sendiri; admin/super admin boleh
-- melihat semua. Penulisan dilakukan lewat service role (bypass RLS) setelah
-- aktor diperiksa di lapisan aplikasi.
DROP POLICY IF EXISTS host_applications_self_read ON public.host_applications;
CREATE POLICY host_applications_self_read ON public.host_applications
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
  );

DROP POLICY IF EXISTS host_applications_self_insert ON public.host_applications;
CREATE POLICY host_applications_self_insert ON public.host_applications
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND status = 'pending');

DROP POLICY IF EXISTS host_applications_admin_update ON public.host_applications;
CREATE POLICY host_applications_admin_update ON public.host_applications
  FOR UPDATE TO authenticated
  USING (public.has_role((select auth.uid()), 'admin'))
  WITH CHECK (public.has_role((select auth.uid()), 'admin'));

-- ---------------------------------------------------------------------------
-- 2. Backfill: host yang sudah ada dianggap approved
-- ---------------------------------------------------------------------------

-- Pemilik role host aktif.
INSERT INTO public.host_applications (user_id, status, reviewed_at, note)
SELECT DISTINCT ur.user_id, 'approved', now(),
  'Host aktif sebelum persetujuan host diberlakukan'
FROM public.user_roles ur
JOIN public.roles r ON r.id = ur.role_id
WHERE r.code = 'host'
  AND ur.revoked_at IS NULL
ON CONFLICT (user_id) DO NOTHING;

-- Pemilik komunitas (host operasional) yang mungkin belum punya role host.
INSERT INTO public.host_applications (user_id, status, reviewed_at, note)
SELECT DISTINCT c.admin_id, 'approved', now(),
  'Pemilik komunitas sebelum persetujuan host diberlakukan'
FROM public.communities c
WHERE c.admin_id IS NOT NULL
ON CONFLICT (user_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 3. Signup: host baru menunggu persetujuan Super Admin
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.assign_signup_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_role TEXT;
  v_role_id UUID;
  v_has_approved_host BOOLEAN := FALSE;
BEGIN
  IF to_regclass('public.roles') IS NULL OR to_regclass('public.user_roles') IS NULL THEN
    RETURN NEW;
  END IF;

  v_role := lower(COALESCE(NEW.raw_user_meta_data->>'role', 'player'));
  IF v_role NOT IN ('player', 'host') THEN
    v_role := 'player';
  END IF;

  BEGIN
    -- Semua akun mendapat role player.
    SELECT id INTO v_role_id FROM public.roles WHERE code = 'player';
    IF v_role_id IS NOT NULL THEN
      INSERT INTO public.user_roles (user_id, role_id, reason)
      VALUES (NEW.id, v_role_id, 'Signup role selection')
      ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL DO NOTHING;
    END IF;

    IF v_role = 'host' THEN
      -- Pendaftaran host dicatat sebagai pengajuan pending. Role host TIDAK
      -- diberikan di sini agar pemain tidak dapat mengakses /host/* atau
      -- membuat konten khusus host sebelum disetujui Super Admin.
      IF to_regclass('public.host_applications') IS NOT NULL THEN
        INSERT INTO public.host_applications (user_id, status, note)
        VALUES (
          NEW.id,
          'pending',
          'Pendaftaran host menunggu persetujuan Super Admin'
        )
        ON CONFLICT (user_id) DO NOTHING;

        SELECT EXISTS (
          SELECT 1
          FROM public.host_applications
          WHERE user_id = NEW.id AND status = 'approved'
        ) INTO v_has_approved_host;
      END IF;

      -- Hanya pengajuan yang sudah disetujui yang mendapat role host.
      IF v_has_approved_host THEN
        SELECT id INTO v_role_id FROM public.roles WHERE code = 'host';
        IF v_role_id IS NOT NULL THEN
          INSERT INTO public.user_roles (user_id, role_id, reason)
          VALUES (NEW.id, v_role_id, 'Approved host application')
          ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL DO NOTHING;
        END IF;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_role ON auth.users;
CREATE TRIGGER on_auth_user_created_role
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_signup_role();

-- ---------------------------------------------------------------------------
-- 4. Pendaftaran tanpa pilihan level awal
-- ---------------------------------------------------------------------------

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

  -- 2) player_ratings -------------------------------------------------------
  -- Semua pemain baru mulai dari MPR 1000; tidak ada kategori awal yang
  -- dipilih, jadi penanda `starting_rating_set_at` langsung diisi agar tidak
  -- ada alur yang meminta pemain memilih level lagi.
  BEGIN
    INSERT INTO public.player_ratings (
      user_id, current_rating, peak_rating, matches_played, wins, losses, draws,
      starting_rating_set_at
    )
    VALUES (
      NEW.id, v_rating, v_rating, 0, 0, 0, 0, now()
    )
    ON CONFLICT (user_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  -- 3) player_profiles ------------------------------------------------------
  BEGIN
    INSERT INTO public.player_profiles (user_id, display_name, completion_score)
    VALUES (NEW.id, v_display_name, 40)
    ON CONFLICT (user_id) DO NOTHING;
  EXCEPTION WHEN OTHERS THEN
    NULL;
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
