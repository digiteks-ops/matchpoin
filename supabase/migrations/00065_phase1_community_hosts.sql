-- ============================================================================
-- MATCHPOIN — Migration 00065: Phase 1 multi-host komunitas + pengajuan host
-- Jalankan di: Supabase Dashboard -> SQL Editor (setelah 00064).
-- Idempoten dan aman untuk data yang sudah ada.
--
-- Menambah:
--   * community_hosts: satu komunitas dapat punya beberapa host; tepat satu
--     host utama (is_main). Data lama di-backfill dari communities.admin_id,
--     sehingga admin_id tetap berarti "host utama" dan kode lama tetap benar.
--   * community_host_requests: pengajuan pemain menjadi host dengan dua jalur:
--     a) join -> bergabung sebagai host ke komunitas yang sudah ada, diputuskan
--        host utama komunitas tersebut;
--     b) new  -> mendaftarkan komunitas baru, diputuskan Super Admin.
--   * is_community_host(): helper RLS untuk semua host (utama maupun tambahan).
--   * decide_community_host_request(): satu transaksi yang menyimpan keputusan
--     sekaligus memberi akses host (komunitas baru, community_hosts,
--     keanggotaan, dan role host global).
--   * RLS komunitas/anggota diperluas dari admin_id ke seluruh host komunitas.
--   * notification_type: community_host_request, community_host_decision.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Nilai enum notifikasi baru
--    (harus di-commit sebelum dipakai di transaksi berikutnya)
-- ---------------------------------------------------------------------------
BEGIN;
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'community_host_request';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'community_host_decision';
COMMIT;

BEGIN;

-- ---------------------------------------------------------------------------
-- 2. community_hosts: banyak host per komunitas, satu host utama
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.community_hosts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  community_id UUID NOT NULL REFERENCES public.communities(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  is_main BOOLEAN NOT NULL DEFAULT FALSE,
  granted_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (community_id, user_id)
);

-- Tepat satu host utama per komunitas.
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_hosts_main
  ON public.community_hosts (community_id) WHERE is_main;
CREATE INDEX IF NOT EXISTS idx_community_hosts_user
  ON public.community_hosts (user_id);

-- Backfill: pemilik komunitas lama menjadi host utama.
INSERT INTO public.community_hosts (community_id, user_id, is_main)
SELECT c.id, c.admin_id, TRUE
FROM public.communities c
WHERE c.admin_id IS NOT NULL
ON CONFLICT (community_id, user_id) DO UPDATE SET is_main = TRUE;

-- ---------------------------------------------------------------------------
-- 3. community_host_requests: pengajuan host (jalur join / new)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.community_host_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('join', 'new')),
  community_id UUID REFERENCES public.communities(id) ON DELETE CASCADE,
  community_name TEXT,
  community_city TEXT,
  community_description TEXT,
  admin_phone TEXT,
  message TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  decided_at TIMESTAMPTZ,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.community_host_requests
  DROP CONSTRAINT IF EXISTS chk_community_host_requests_target;
ALTER TABLE public.community_host_requests
  ADD CONSTRAINT chk_community_host_requests_target
  CHECK (
    (kind = 'join' AND community_id IS NOT NULL)
    OR (kind = 'new' AND community_id IS NULL AND community_name IS NOT NULL)
  );

CREATE INDEX IF NOT EXISTS idx_community_host_requests_status
  ON public.community_host_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_host_requests_community
  ON public.community_host_requests (community_id, status);
CREATE INDEX IF NOT EXISTS idx_community_host_requests_user
  ON public.community_host_requests (user_id, created_at DESC);

-- Satu pengajuan menunggu per pemain per komunitas, dan satu per komunitas baru.
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_host_requests_pending_join
  ON public.community_host_requests (user_id, community_id)
  WHERE status = 'pending' AND kind = 'join';
CREATE UNIQUE INDEX IF NOT EXISTS uq_community_host_requests_pending_new
  ON public.community_host_requests (user_id)
  WHERE status = 'pending' AND kind = 'new';

-- ---------------------------------------------------------------------------
-- 4. Helper: apakah user adalah host (utama/tambahan) komunitas ini?
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_community_host(p_user_id UUID, p_community_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_user_id IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.community_hosts h
      WHERE h.community_id = p_community_id AND h.user_id = p_user_id
    )
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = p_community_id AND c.admin_id = p_user_id
    )
  );
$$;

CREATE OR REPLACE FUNCTION public.is_community_main_host(p_user_id UUID, p_community_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p_user_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.communities c
    WHERE c.id = p_community_id AND c.admin_id = p_user_id
  );
$$;

-- ---------------------------------------------------------------------------
-- 5. Keputusan pengajuan host
--    Jalur join -> host utama komunitas (atau Super Admin).
--    Jalur new  -> Super Admin.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.decide_community_host_request(
  p_request_id UUID,
  p_actor_id UUID,
  p_approve BOOLEAN,
  p_note TEXT DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_req public.community_host_requests%ROWTYPE;
  v_community_id UUID;
  v_role_id UUID;
  v_is_super BOOLEAN;
  v_is_main BOOLEAN;
BEGIN
  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION 'Aktor wajib diidentifikasi.';
  END IF;

  -- Bila dipanggil dengan sesi pengguna, aktor harus benar-benar pengguna
  -- tersebut supaya p_actor_id tidak bisa dipakai memalsukan identitas.
  IF (select auth.uid()) IS NOT NULL AND (select auth.uid()) <> p_actor_id THEN
    RAISE EXCEPTION 'Aktor tidak sesuai dengan sesi.';
  END IF;

  SELECT * INTO v_req
  FROM public.community_host_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengajuan host tidak ditemukan.';
  END IF;
  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Pengajuan host sudah diproses.';
  END IF;

  v_is_super := public.has_role(p_actor_id, 'super_admin');

  IF v_req.kind = 'join' THEN
    SELECT (c.admin_id = p_actor_id) INTO v_is_main
    FROM public.communities c
    WHERE c.id = v_req.community_id;

    IF NOT COALESCE(v_is_main, FALSE) AND NOT v_is_super THEN
      RAISE EXCEPTION 'Hanya host utama komunitas yang dapat memutuskan pengajuan ini.';
    END IF;
  ELSE
    IF NOT v_is_super THEN
      RAISE EXCEPTION 'Hanya Super Admin yang dapat memutuskan pendaftaran komunitas baru.';
    END IF;
  END IF;

  IF p_approve THEN
    IF v_req.kind = 'join' THEN
      v_community_id := v_req.community_id;
    ELSE
      INSERT INTO public.communities (name, description, city, admin_phone, admin_id)
      VALUES (
        btrim(v_req.community_name),
        NULLIF(btrim(COALESCE(v_req.community_description, '')), ''),
        NULLIF(btrim(COALESCE(v_req.community_city, '')), ''),
        NULLIF(btrim(COALESCE(v_req.admin_phone, '')), ''),
        v_req.user_id
      )
      RETURNING id INTO v_community_id;

      INSERT INTO public.community_hosts (community_id, user_id, is_main, granted_by)
      VALUES (v_community_id, v_req.user_id, TRUE, p_actor_id)
      ON CONFLICT (community_id, user_id) DO UPDATE SET is_main = TRUE;
    END IF;

    -- Jalur join: pendaftar menjadi host tambahan (bukan host utama).
    IF v_req.kind = 'join' THEN
      INSERT INTO public.community_hosts (community_id, user_id, is_main, granted_by)
      VALUES (v_community_id, v_req.user_id, FALSE, p_actor_id)
      ON CONFLICT (community_id, user_id) DO UPDATE
        SET granted_by = EXCLUDED.granted_by;
    END IF;

    -- Keanggotaan komunitas ditandai host agar tampil sebagai pengelola.
    INSERT INTO public.community_members (
      community_id, user_id, role, status, requested_at, joined_at, decided_at, decided_by
    )
    VALUES (
      v_community_id, v_req.user_id, 'host', 'approved', now(), now(), now(), p_actor_id
    )
    ON CONFLICT (community_id, user_id) DO UPDATE
      SET role = 'host',
          status = 'approved',
          decided_at = now(),
          decided_by = p_actor_id,
          joined_at = COALESCE(public.community_members.joined_at, now());

    -- Role host global supaya pemain dapat mengakses area /host.
    SELECT id INTO v_role_id FROM public.roles WHERE code = 'host';
    IF v_role_id IS NOT NULL THEN
      INSERT INTO public.user_roles (user_id, role_id, assigned_by, reason)
      VALUES (v_req.user_id, v_role_id, p_actor_id, 'Pengajuan host komunitas disetujui')
      ON CONFLICT (user_id, role_id) WHERE revoked_at IS NULL
      DO UPDATE SET
        assigned_by = EXCLUDED.assigned_by,
        assigned_at = now(),
        reason = EXCLUDED.reason,
        revoked_by = NULL,
        revoked_at = NULL;
    END IF;
  END IF;

  UPDATE public.community_host_requests
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
      decided_by = p_actor_id,
      decided_at = now(),
      note = NULLIF(btrim(COALESCE(p_note, '')), '')
  WHERE id = p_request_id;

  RETURN v_community_id;
END $$;

-- ---------------------------------------------------------------------------
-- 6. RLS: community_hosts dan community_host_requests
-- ---------------------------------------------------------------------------

ALTER TABLE public.community_hosts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_host_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS community_hosts_read ON public.community_hosts;
CREATE POLICY community_hosts_read ON public.community_hosts
  FOR SELECT TO anon, authenticated USING (TRUE);

DROP POLICY IF EXISTS community_hosts_manage ON public.community_hosts;
CREATE POLICY community_hosts_manage ON public.community_hosts
  FOR ALL TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin')
    OR public.is_community_main_host((select auth.uid()), community_id)
  )
  WITH CHECK (
    public.has_role((select auth.uid()), 'admin')
    OR public.is_community_main_host((select auth.uid()), community_id)
  );

DROP POLICY IF EXISTS community_host_requests_read ON public.community_host_requests;
CREATE POLICY community_host_requests_read ON public.community_host_requests
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
    OR (
      kind = 'join'
      AND public.is_community_main_host((select auth.uid()), community_id)
    )
  );

DROP POLICY IF EXISTS community_host_requests_insert ON public.community_host_requests;
CREATE POLICY community_host_requests_insert ON public.community_host_requests
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (select auth.uid()) AND status = 'pending');

DROP POLICY IF EXISTS community_host_requests_decide ON public.community_host_requests;
CREATE POLICY community_host_requests_decide ON public.community_host_requests
  FOR UPDATE TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin')
    OR (
      kind = 'join'
      AND public.is_community_main_host((select auth.uid()), community_id)
    )
  )
  WITH CHECK (
    public.has_role((select auth.uid()), 'admin')
    OR (
      kind = 'join'
      AND public.is_community_main_host((select auth.uid()), community_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 7. RLS lama: seluruh host komunitas (bukan hanya admin_id) boleh mengelola
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS communities_host_update ON public.communities;
CREATE POLICY communities_host_update ON public.communities
  FOR UPDATE TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin')
    OR public.is_community_host((select auth.uid()), id)
  )
  WITH CHECK (
    public.has_role((select auth.uid()), 'admin')
    OR public.is_community_host((select auth.uid()), id)
  );

-- Menghapus komunitas tetap hanya host utama (dan admin).
DROP POLICY IF EXISTS communities_host_delete ON public.communities;
CREATE POLICY communities_host_delete ON public.communities
  FOR DELETE TO authenticated
  USING (
    admin_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
  );

DROP POLICY IF EXISTS community_members_read_private ON public.community_members;
CREATE POLICY community_members_read_private ON public.community_members
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
    OR public.is_community_host((select auth.uid()), community_id)
  );

DROP POLICY IF EXISTS community_members_insert ON public.community_members;
CREATE POLICY community_members_insert ON public.community_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = (select auth.uid())
      AND role = 'player'
      AND status = 'pending'
    )
    OR public.has_role((select auth.uid()), 'admin')
    OR public.is_community_host((select auth.uid()), community_id)
  );

DROP POLICY IF EXISTS community_members_manage ON public.community_members;
CREATE POLICY community_members_manage ON public.community_members
  FOR UPDATE TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin')
    OR public.is_community_host((select auth.uid()), community_id)
  )
  WITH CHECK (
    public.has_role((select auth.uid()), 'admin')
    OR public.is_community_host((select auth.uid()), community_id)
  );

DROP POLICY IF EXISTS community_members_delete ON public.community_members;
CREATE POLICY community_members_delete ON public.community_members
  FOR DELETE TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
    OR public.is_community_host((select auth.uid()), community_id)
  );

-- ---------------------------------------------------------------------------
-- 8. RLS pembuatan pertandingan: host komunitas mana pun boleh menyelenggarakan
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS "organizers can create matches" ON public.matches;
CREATE POLICY "organizers can create matches"
  ON public.matches
  FOR INSERT TO authenticated
  WITH CHECK (
    organizer_id = (select auth.uid())
    AND (
      public.has_role((select auth.uid()), 'admin')
      OR (
        public.has_role((select auth.uid()), 'host')
        AND (
          community_id IS NULL
          OR public.is_community_host((select auth.uid()), community_id)
        )
      )
    )
  );

COMMIT;
