-- ============================================================================
-- MATCHPOIN — Migration 00058: status `expired` untuk tantangan kedaluwarsa
-- Run in: Supabase Dashboard -> SQL Editor (after 00057).
-- Idempotent and safe for existing data (only extends the status enum).
--
-- Latar belakang (Phase 4 PART 1): pemain biasa kini bisa mengirim TANTANGAN
-- ke pemain lain. Tantangan yang belum diterima sampai jadwal pertandingan
-- lewat harus menjadi **Kedaluwarsa**, bukan tetap menggantung sebagai `open`.
-- Nilai enum ditambahkan di migrasi terpisah karena `ALTER TYPE ... ADD VALUE`
-- tidak boleh langsung dipakai di transaksi yang sama; fungsi yang memakai
-- nilai `expired` ada di 00059_phase4_player_matches.sql.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_type t
      JOIN pg_namespace n ON n.oid = t.typnamespace
     WHERE n.nspname = 'public' AND t.typname = 'match_status'
  ) THEN
    EXECUTE 'ALTER TYPE public.match_status ADD VALUE IF NOT EXISTS ''expired''';
    EXECUTE 'ALTER TYPE public.match_status ADD VALUE IF NOT EXISTS ''declined''';
  END IF;
END $$;

-- Kolom penanda tantangan. Metadata tetap sumber kebenaran untuk kategori,
-- tetapi kolom ini membuat indeks parsial untuk pemindaian kedaluwarsa.
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS is_challenge BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS expired_at TIMESTAMPTZ;

COMMENT ON COLUMN public.matches.is_challenge IS
  'TRUE bila pertandingan dibuat sebagai tantangan pribadi yang menunggu diterima lawan.';
COMMENT ON COLUMN public.matches.expired_at IS
  'Saat tantangan kedaluwarsa karena jadwalnya lewat tanpa diterima lawan.';
