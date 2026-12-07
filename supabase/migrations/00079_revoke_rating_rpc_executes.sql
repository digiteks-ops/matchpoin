-- ============================================================================
-- 00079 — S-2 (audit 2026-12): cabut EXECUTE RPC rating dari anon/authenticated
-- ============================================================================
-- Masalah:
--   Lima RPC rating di bawah adalah SECURITY DEFINER dan tidak memiliki
--   pemeriksaan auth internal. Selama EXECUTE diberikan ke `authenticated`,
--   pengguna yang login dapat memanggilnya langsung dari klien Supabase
--   mereka (mis. `supabase.rpc('apply_match_rating_changes', ...)`) dan
--   menulis ulang MPR/EXP pemain lain — RLS tidak melindungi karena fungsi
--   berjalan sebagai owner (definer).
--
-- Solusi:
--   Aplikasi hanya memanggil RPC ini dari server (rating-service.ts) lewat
--   service-role client (perubahan kode Fase G: `writer = createAdminClient()`
--   untuk semua tulis rating). Cabut EXECUTE dari PUBLIC/anon/authenticated;
--   beri kembali eksplisit ke service_role agar jalur server tidak berubah.
--
-- Catatan untuk migrasi masa depan:
--   `ALTER DEFAULT PRIVILEGES` pada skema public ini pernah memberi EXECUTE
--   ke `anon` untuk setiap fungsi baru. RPC rating baru WAJIB mencabut
--   grant itu secara eksplisit (pola REVOKE ... FROM PUBLIC, anon,
--   authenticated di bawah), atau memuat pemeriksaan auth internal
--   (auth.uid()) seperti confirm_match_result dkk.
--
-- Fungsi yang dicakup (semuanya tanpa cek auth internal, terverifikasi di
-- produksi 2026-12-08):
--   1. mpr_set_player_rating          — tulis rating langsung (fallback)
--   2. apply_match_rating_change      — versi tunggal (tidak dipakai aplikasi)
--   3. apply_match_rating_changes     — batch per pertandingan (dipakai)
--   4. award_match_exp                — EXP match (tidak dipakai aplikasi)
--   5. mpr_recalculate_player_history — recalculasi dari riwayat (dipakai)
-- ============================================================================

-- 1. mpr_set_player_rating
REVOKE EXECUTE ON FUNCTION public.mpr_set_player_rating(uuid, integer, integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.mpr_set_player_rating(uuid, integer, integer, integer)
  TO service_role;

-- 2. apply_match_rating_change (versi tunggal)
REVOKE EXECUTE ON FUNCTION public.apply_match_rating_change(uuid, uuid, numeric, numeric, numeric, text, text, uuid, numeric, integer, integer, integer, integer, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.apply_match_rating_change(uuid, uuid, numeric, numeric, numeric, text, text, uuid, numeric, integer, integer, integer, integer, numeric)
  TO service_role;

-- 3. apply_match_rating_changes (batch)
REVOKE EXECUTE ON FUNCTION public.apply_match_rating_changes(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.apply_match_rating_changes(uuid, jsonb)
  TO service_role;

-- 4. award_match_exp
REVOKE EXECUTE ON FUNCTION public.award_match_exp(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.award_match_exp(uuid)
  TO service_role;

-- 5. mpr_recalculate_player_history
REVOKE EXECUTE ON FUNCTION public.mpr_recalculate_player_history(uuid, integer, integer, integer, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.mpr_recalculate_player_history(uuid, integer, integer, integer, jsonb)
  TO service_role;

-- Verifikasi (opsional, untuk eksekusi manual):
--   SELECT proname,
--          has_function_privilege('anon', oid, 'EXECUTE') AS anon,
--          has_function_privilege('authenticated', oid, 'EXECUTE') AS authed,
--          has_function_privilege('service_role', oid, 'EXECUTE') AS service
--   FROM pg_proc
--   WHERE pronamespace = 'public'::regnamespace
--     AND proname IN ('mpr_set_player_rating','apply_match_rating_change',
--                     'apply_match_rating_changes','award_match_exp',
--                     'mpr_recalculate_player_history');
--   Diharapkan: anon=f  authed=f  service=t untuk kelima fungsi.
