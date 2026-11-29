-- ============================================================================
-- MATCHPOIN — Migration 00063: community invitations require player confirmation
-- Run in: Supabase Dashboard -> SQL Editor (after 00062).
-- Additive and safe for existing data (no row is deleted or rewritten).
--
-- A host adding a player no longer makes them a member immediately. The row is
-- stored as a pending invitation and the player must accept or decline it.
--
-- Adds:
--   * community_members.invited_by. When set together with status = 'pending',
--     the row is a host invitation waiting for the player. When NULL, a pending
--     row keeps the existing meaning: a player request waiting for the host.
--   * Insert RLS hardening so players cannot self-insert an invitation.
--   * notification_type values for invitations and invitation decisions.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Invitation marker
-- ---------------------------------------------------------------------------

ALTER TABLE public.community_members
  ADD COLUMN IF NOT EXISTS invited_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_community_members_invited_by
  ON public.community_members (invited_by)
  WHERE invited_by IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 2. RLS: only hosts/admins may create an invitation row
-- ---------------------------------------------------------------------------
-- A player may still self-insert a plain join request, but must not be able to
-- forge invited_by and then approve their own invitation.

DROP POLICY IF EXISTS community_members_insert ON public.community_members;
CREATE POLICY community_members_insert ON public.community_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (
      user_id = (select auth.uid())
      AND role = 'player'
      AND status = 'pending'
      AND invited_by IS NULL
    )
    OR public.has_role((select auth.uid()), 'admin')
    OR EXISTS (
      SELECT 1 FROM public.communities c
      WHERE c.id = community_members.community_id
        AND c.admin_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- 3. Notification types
-- ---------------------------------------------------------------------------

ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'community_invite';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'community_invite_decision';