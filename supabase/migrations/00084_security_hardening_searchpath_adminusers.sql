-- ============================================================================
-- 00084 — Security hardening round 2: search_path pinning + admin_users policy
-- ============================================================================
-- Audit 2026-12-08 (lanjutan) menemukan dua masalah:
--
-- 1. DELAPAN fungsi SECURITY DEFINER tanpa `SET search_path` — pembajakan
--    search_path oleh role non-privileged bisa menyasar objek dengan nama sama di skema
--    lain (pola yang sama dengan S-4 yang diperbaiki 00069 untuk RPC rating).
--    Perbaikan: pin ke 'public', 'pg_temp' (pola yang dipakai fungsi lain).
--    Semantik tidak berubah; hanya keamanan resolusi nama yang diketatkan.
--
-- 2. Policy "Super admins can manage admin users" di `admin_users` merujuk
--    dirinya sendiri di dalam qual → "infinite recursion detected in policy"
--    (HTTP 500) untuk KLIEN apa pun yang menyentuh tabel itu (terverifikasi:
--    anon GET /rest/v1/admin_users → 500 42P17). Tabel legacy (0 baris, tidak
--    dipakai kode aplikasi; backfill ke user_roles sudah terjadi di 00013)
--    tapi masih dirujuk dua fungsi hidup (approve_walkover,
--    is_admin_or_moderator), jadi tabel dipertahankan — policy-nya yang
--    diperbaiki via helper SECURITY DEFINER non-rekursif.
-- ============================================================================

-- --- 1. Pin search_path ----------------------------------------------------
ALTER FUNCTION public.are_users_blocked(uuid, uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_user_city() SET search_path = public, pg_temp;
ALTER FUNCTION public.is_admin_or_moderator() SET search_path = public, pg_temp;
ALTER FUNCTION public.is_community_admin(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.is_community_member(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.is_match_organizer(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.is_match_participant(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION public.is_owner(uuid) SET search_path = public, pg_temp;

-- --- 2. Fix rekursi policy admin_users -------------------------------------
-- Helper non-rekursif: apakah pemanggil saat ini super_admin aktif di
-- admin_users. SECURITY DEFINER + search_path pin; tanpa argumen; hanya baca.
CREATE OR REPLACE FUNCTION public.is_active_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users au
    WHERE au.user_id = (select auth.uid())
      AND au.role = 'super_admin'::public.admin_role
      AND au.is_active = true
  );
$$;

COMMENT ON FUNCTION public.is_active_super_admin() IS
  'Non-recursive replacement for the self-referencing admin_users super-admin policy qual (audit 2026-12-08).';

DROP POLICY IF EXISTS "Super admins can manage admin users" ON public.admin_users;
CREATE POLICY "Super admins can manage admin users" ON public.admin_users
  AS PERMISSIVE
  FOR ALL
  TO PUBLIC
  USING (public.is_active_super_admin());

-- --- Verifikasi (opsional, harus 0 baris) -----------------------------------
-- SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
--  WHERE n.nspname='public' AND p.prosecdef
--    AND (p.proconfig IS NULL OR NOT (array_to_string(p.proconfig,' ') LIKE '%search_path%'));
-- Uji perilaku: anon GET /rest/v1/admin_users → bukan 500 lagi (401/200-0-baris).