-- ============================================================================
-- MATCHPOIN — Migration 00051: retire the legacy UTR/DTR decimal scale
-- Run in: Supabase Dashboard -> SQL Editor (after 00050).
-- Idempotent and safe to re-run.
--
-- Rating aktif sekarang hanya MPR (MatchPoin Rating):
--   - rating awal semua pemain baru = 1000
--   - kategori Beginner 0–1099, Intermediate 1100–1599,
--     Advanced 1600–1999, Expert 2000+
--   - skala lama 1.00–10.00 (UTR/DTR) TIDAK dipakai lagi.
--
-- Fungsi konversi lama hanya dipakai sekali oleh migration 00030. Menyimpannya
-- membuat skala desimal seolah-olah masih berlaku, jadi fungsi tersebut
-- dihapus. Tidak ada data rating yang diubah di sini: migration 00030 sudah
-- mengonversi baris lama, dan 00041 menetapkan default MPR 1000.
-- ============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.dtr_convert_legacy_rating(NUMERIC);

-- Normalize any never-converted legacy rows (for example UTR 3.9 or 4.1).
-- A row whose current AND peak ratings are both on the old 1.00–10.00 scale is
-- unambiguously legacy. MPR rows always started at 1000, so they are untouched.
UPDATE public.player_ratings
SET current_rating = 1000.00,
    peak_rating = 1000.00,
    updated_at = now()
WHERE current_rating > 0
  AND current_rating <= 10
  AND peak_rating <= 10;

DO $do$
BEGIN
  IF to_regclass('public.player_ratings') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.player_ratings ALTER COLUMN current_rating SET DEFAULT 1000.00';
    EXECUTE 'ALTER TABLE public.player_ratings ALTER COLUMN peak_rating SET DEFAULT 1000.00';

    EXECUTE $comment$
      COMMENT ON COLUMN public.player_ratings.current_rating IS
        'MPR (MatchPoin Rating). Starts at 1000; scale 0-2000+. Legacy 1.00-10.00 UTR/DTR scale is retired.'
    $comment$;
    EXECUTE $comment$
      COMMENT ON COLUMN public.player_ratings.peak_rating IS
        'Highest MPR (MatchPoin Rating) reached. Scale 0-2000+; legacy decimal scale is retired.'
    $comment$;
  END IF;
END
$do$;

COMMIT;