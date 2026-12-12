-- ============================================================================
-- 00092 — Index kategori pertandingan untuk klasemen global
-- ============================================================================
-- Klasemen turnamen kini dihitung dari SEMUA pertandingan terkonfirmasi per
-- kategori (lihat src/lib/tournaments/qualification-core.mjs dan
-- getLeagueOverview). Query-nya memfilter `matches.metadata->>'category'`,
-- yang sebelumnya tidak punya index sehingga setiap muat halaman klasemen
-- memindai seluruh tabel `matches`.
--
-- Index ekspresi ini membuat filter kategori memakai index. Sengaja TANPA
-- klausa WHERE: planner tidak bisa membuktikan bahwa
-- `metadata->>'category' = $1` menyiratkan `metadata ? 'category'`, sehingga
-- index parsial tidak pernah dipakai (diverifikasi dengan EXPLAIN pada
-- 2026-12-09).
--
-- Idempoten: CREATE INDEX IF NOT EXISTS, dan index parsial versi awal dihapus
-- bila sempat dibuat.
-- ============================================================================

BEGIN;

DROP INDEX IF EXISTS public.idx_matches_metadata_category;

CREATE INDEX IF NOT EXISTS idx_matches_metadata_category
  ON public.matches ((metadata ->> 'category'));

COMMENT ON INDEX public.idx_matches_metadata_category IS
  'Filter kategori klasemen global turnamen (metadata->>category).';

COMMIT;
