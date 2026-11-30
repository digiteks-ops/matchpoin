-- ============================================================================
-- MATCHPOIN — Migration 00068: hapus policy lama community_members
-- Jalankan di: Supabase Dashboard -> SQL Editor (setelah 00067).
-- Idempoten dan aman untuk data yang sudah ada.
--
-- MASALAH
-- Tabel `public.community_members` di database live masih menyimpan policy
-- bawaan schema lama yang tidak pernah dibuat/di-drop oleh migrasi mana pun:
--
--   * "Members can view community members"  (SELECT, USING is_community_member)
--   * "Users can join public communities"   (INSERT)
--   * "Users can request to join private..." (INSERT)
--   * "Users can leave communities"         (UPDATE)
--   * "Admins can manage members"           (ALL)
--
-- Policy RLS digabung dengan OR, jadi satu policy yang permisif membatalkan
-- policy ketat dari 00047/00056/00065. Dampak yang terbukti di live:
--
--   1. KEBOCORAN BACA — anggota komunitas bisa membaca baris anggota lain
--      (termasuk baris berstatus `pending`) di komunitas yang sama, padahal
--      00056 sengaja membatasi baca ke baris `approved` atau milik sendiri.
--   2. ESKALASI — "Users can join public communities" hanya memeriksa
--      `auth.uid() = user_id` plus komunitas publik, TANPA memaksa
--      `status = 'pending'`. Pemain bisa langsung memasukkan dirinya sebagai
--      `approved`, melewati persetujuan host.
--
-- Migrasi ini menghapus policy lama tersebut sehingga yang berlaku hanya
-- policy dari 00047/00056/00065.
-- ============================================================================

BEGIN;

DROP POLICY IF EXISTS "Members can view community members" ON public.community_members;
DROP POLICY IF EXISTS "Users can join public communities" ON public.community_members;
DROP POLICY IF EXISTS "Users can request to join private communities" ON public.community_members;
DROP POLICY IF EXISTS "Users can leave communities" ON public.community_members;
DROP POLICY IF EXISTS "Admins can manage members" ON public.community_members;

-- Pastikan policy yang seharusnya berlaku tetap ada (idempoten bila migrasi
-- sebelumnya sudah dijalankan).
ALTER TABLE public.community_members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS community_members_read_public ON public.community_members;
CREATE POLICY community_members_read_public ON public.community_members
  FOR SELECT TO anon, authenticated
  USING (status = 'approved');

DROP POLICY IF EXISTS community_members_read_private ON public.community_members;
CREATE POLICY community_members_read_private ON public.community_members
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.has_role((SELECT auth.uid()), 'admin')
    OR public.is_community_host((SELECT auth.uid()), community_id)
  );

DROP POLICY IF EXISTS community_members_insert ON public.community_members;
CREATE POLICY community_members_insert ON public.community_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = (SELECT auth.uid())
      AND role = 'player'
      AND status = 'pending'
    )
    OR public.has_role((SELECT auth.uid()), 'admin')
    OR public.is_community_host((SELECT auth.uid()), community_id)
  );

DROP POLICY IF EXISTS community_members_manage ON public.community_members;
CREATE POLICY community_members_manage ON public.community_members
  FOR UPDATE TO authenticated
  USING (
    public.has_role((SELECT auth.uid()), 'admin')
    OR public.is_community_host((SELECT auth.uid()), community_id)
  )
  WITH CHECK (
    public.has_role((SELECT auth.uid()), 'admin')
    OR public.is_community_host((SELECT auth.uid()), community_id)
  );

DROP POLICY IF EXISTS community_members_delete ON public.community_members;
CREATE POLICY community_members_delete ON public.community_members
  FOR DELETE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    OR public.has_role((SELECT auth.uid()), 'admin')
    OR public.is_community_host((SELECT auth.uid()), community_id)
  );

COMMIT;