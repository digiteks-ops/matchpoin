-- ============================================================================
-- 00081 — P2-1 (audit 2026-12 S-9): tabel pelacakan migrasi
-- ============================================================================
-- Masalah (S-9): tidak ada tabel pelacakan migrasi — drift repo vs produksi
-- tidak terlihat. Bukti yang sudah ada: dua file 00072_* di repo (collision),
-- `public.migration_markers` ad-hoc (hanya mencatat 00069), dan status apply
-- per file hanya diketahui dari log audit.
--
-- Solusi:
--   1. Tabel `public.schema_migrations` — satu baris per file migrasi yang
--      diterapkan, berisi hash konten (SHA-256) untuk deteksi perubahan file
--      setelah diterapkan.
--   2. Baris `migration_markers` (00069) dipindah ke tabel baru, tabel ad-hoc
--      dihapus.
--   3. Backfill + skrip drift (scripts/supabase/migration-drift.mjs,
--      `npm run audit:migrations`) membandingkan file repo vs tabel.
--
-- Akses: RLS aktif TANPA policy → semua akses anon/authenticated ditolak; hanya owner
-- (postgres via Management API) yang bisa membaca. Tabel ini internal-operational.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.schema_migrations (
  id            TEXT PRIMARY KEY,              -- nama file migrasi (mis. 00069_mpr_elo.sql)
  name          TEXT NOT NULL,                 -- nama file tanpa path
  content_hash  TEXT,                          -- SHA-256 isi file (null = belum di-hash)
  applied_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  source        TEXT NOT NULL DEFAULT 'manual' -- provenance backfill/verifikasi
);

COMMENT ON TABLE public.schema_migrations IS
  'Pelacakan migrasi (audit 2026-12 S-9 / P2-1). Satu baris per file migrasi yang diterapkan. Lihat scripts/supabase/migration-drift.mjs.';

ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY;
-- Sengaja tanpa policy: semua akses anon/authenticated ditolak.
-- Owner (postgres) tidak terpengaruh RLS; Management API berjalan sebagai owner.

-- Pindahkan catatan ad-hoc Fase B ke tabel baru.
INSERT INTO public.schema_migrations (id, name, content_hash, applied_at, source)
VALUES ('00069_mpr_elo.sql', '00069_mpr_elo.sql', NULL,
        COALESCE((SELECT applied_at FROM public.migration_markers WHERE id = '00069_mpr_elo'), now()),
        'migrated-from-migration_markers')
ON CONFLICT (id) DO NOTHING;

DROP TABLE IF EXISTS public.migration_markers;

-- Verifikasi (opsional):
--   SELECT id, name, applied_at, source FROM public.schema_migrations ORDER BY id;
