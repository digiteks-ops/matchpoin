-- ============================================================================
-- MATCHPOIN — Migration 00060: pemain membuat pertandingan + bucket foto bukti
-- Run in: Supabase Dashboard -> SQL Editor (after 00059).
-- Idempotent and safe for existing data.
--
-- 1. RLS `matches` INSERT: pemain biasa (tanpa role host) boleh membuat
--    pertandingan atas namanya sendiri. Komunitas hanya boleh dipasang bila
--    pembuat adalah anggota komunitas tersebut (atau admin-nya).
--    Aturan lama untuk host/admin TETAP berlaku (policy bersifat OR).
-- 2. Bucket privat `match-proofs` (maks 1 MB) untuk foto bukti hasil
--    pertandingan. Tidak dapat dibaca publik: hanya peserta pertandingan dan
--    admin, dan aplikasi selalu menyajikan tautan bertanda tangan (signed URL).
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Pemain biasa boleh membuat pertandingan sendiri
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "players can create matches" ON public.matches;
CREATE POLICY "players can create matches"
  ON public.matches
  FOR INSERT TO authenticated
  WITH CHECK (
    organizer_id = (select auth.uid())
    AND is_private IS NOT NULL
    AND (
      community_id IS NULL
      OR EXISTS (
        SELECT 1 FROM public.communities c
        WHERE c.id = matches.community_id
          AND c.admin_id = (select auth.uid())
      )
      OR EXISTS (
        SELECT 1 FROM public.community_members cm
        WHERE cm.community_id = matches.community_id
          AND cm.user_id = (select auth.uid())
          AND cm.status = 'approved'
      )
    )
  );

-- ---------------------------------------------------------------------------
-- 2. Bucket privat untuk foto bukti (pemenang raket ke atas, yang kalah ke bawah)
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'match-proofs',
  'match-proofs',
  FALSE,
  1048576,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "match proof photos readable by participants" ON storage.objects;
CREATE POLICY "match proof photos readable by participants"
  ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'match-proofs'
    AND (
      public.has_role((select auth.uid()), 'admin')
      OR public.is_match_participant(
        NULLIF(split_part(name, '/', 2), '')::UUID,
        (select auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS "match proof photos uploadable by participants" ON storage.objects;
CREATE POLICY "match proof photos uploadable by participants"
  ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'match-proofs'
    AND public.is_match_participant(
      NULLIF(split_part(name, '/', 2), '')::UUID,
      (select auth.uid())
    )
  );

DROP POLICY IF EXISTS "match proof photos removable by uploader" ON storage.objects;
CREATE POLICY "match proof photos removable by uploader"
  ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'match-proofs'
    AND (
      owner = (select auth.uid())
      OR public.has_role((select auth.uid()), 'admin')
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Indeks: antrean sanggahan admin
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_match_results_status_submitted
  ON public.match_results (status, submitted_at DESC);

COMMIT;
