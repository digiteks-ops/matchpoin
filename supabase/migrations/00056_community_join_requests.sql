-- ============================================================================
-- MATCHPOIN — Migration 00056: community join requests and host approval
-- Run in: Supabase Dashboard -> SQL Editor (after 00055).
-- Idempotent and safe for existing data.
--
-- Adds:
--   * communities.description (host-editable community description).
--   * community_members.status (pending | approved | rejected) +
--     requested_at/decided_at/decided_by. Existing rows become approved.
--   * RLS: players may only self-insert pending requests; hosts decide them.
--   * notification_type values for join requests and decisions.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Community description
-- ---------------------------------------------------------------------------

ALTER TABLE public.communities
  ADD COLUMN IF NOT EXISTS description TEXT;

-- ---------------------------------------------------------------------------
-- 2. Membership request status
-- ---------------------------------------------------------------------------

ALTER TABLE public.community_members
  ADD COLUMN IF NOT EXISTS status TEXT,
  ADD COLUMN IF NOT EXISTS requested_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS decided_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS decided_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

-- Legacy rows were already members before the approval flow existed.
UPDATE public.community_members
SET status = 'approved'
WHERE status IS NULL;

UPDATE public.community_members
SET requested_at = joined_at
WHERE requested_at IS NULL;

-- Trusted paths (referral signup, host-direct add) keep auto-approving.
-- Players still cannot self-insert an approved row because of the insert RLS
-- policy below.
ALTER TABLE public.community_members
  ALTER COLUMN status SET DEFAULT 'approved',
  ALTER COLUMN status SET NOT NULL,
  ALTER COLUMN requested_at SET DEFAULT now(),
  ALTER COLUMN requested_at SET NOT NULL;

ALTER TABLE public.community_members
  DROP CONSTRAINT IF EXISTS chk_community_members_status;
ALTER TABLE public.community_members
  ADD CONSTRAINT chk_community_members_status
  CHECK (status IN ('pending', 'approved', 'rejected'));

CREATE INDEX IF NOT EXISTS idx_community_members_status
  ON public.community_members (community_id, status);

-- ---------------------------------------------------------------------------
-- 3. RLS: approved members are public, requests are private to the player/host
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS community_members_read ON public.community_members;
DROP POLICY IF EXISTS community_members_read_public ON public.community_members;
DROP POLICY IF EXISTS community_members_read_private ON public.community_members;

CREATE POLICY community_members_read_public ON public.community_members
  FOR SELECT TO anon, authenticated
  USING (status = 'approved');

CREATE POLICY community_members_read_private ON public.community_members
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = community_members.community_id
        AND c.admin_id = (select auth.uid())
    )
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
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = community_members.community_id
        AND c.admin_id = (select auth.uid())
    )
  );

-- The update policy is unchanged in shape, but recreate it so this migration
-- is self-contained after the column change above.
DROP POLICY IF EXISTS community_members_manage ON public.community_members;
CREATE POLICY community_members_manage ON public.community_members
  FOR UPDATE TO authenticated
  USING (
    public.has_role((select auth.uid()), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = community_members.community_id
        AND c.admin_id = (select auth.uid())
    )
  )
  WITH CHECK (
    public.has_role((select auth.uid()), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = community_members.community_id
        AND c.admin_id = (select auth.uid())
    )
  );

DROP POLICY IF EXISTS community_members_delete ON public.community_members;
CREATE POLICY community_members_delete ON public.community_members
  FOR DELETE TO authenticated
  USING (
    user_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = community_members.community_id
        AND c.admin_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 4. Notification types
-- ---------------------------------------------------------------------------

ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'community_join_request';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'community_join_decision';