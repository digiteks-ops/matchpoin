-- ============================================================================
-- MATCHPOIN — Migration 00065: hapus blokir anti-rematch liga
--
-- Pemain bebas bermain dengan siapa pun, termasuk lawan yang sama dan teman.
-- Aplikasi tetap menampilkan PERINGATAN (metadata.rematch_warning) saat
-- pasangan yang sama sudah pernah dipertemukan, tetapi pertandingan tetap
-- boleh dibuat.
--
-- Idempoten: aman dijalankan berulang.
-- ============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_assert_league_single_pairing ON public.match_participants;

-- Fungsi pengaman tidak dipakai lagi; dihapus agar tidak ada jalur lain yang
-- memanggilnya dan memblokir jadwal.
DROP FUNCTION IF EXISTS public.assert_league_single_pairing();

COMMIT;
