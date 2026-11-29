-- ============================================================================
-- MATCHPOIN — Migration 00057: community logo storage and branding
-- Run in: Supabase Dashboard -> SQL Editor (after 00056).
-- Idempotent and safe for existing data.
--
-- Adds:
--   * communities.logo_key + logo_updated_at (cache-busting).
--   * Public community-logos storage bucket (2 MB, png/jpg/webp).
--   * Storage RLS: only the approved host (community admin) can write/delete.
--   * file_metadata.kind accepts community_logo.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Logo columns
-- ---------------------------------------------------------------------------

ALTER TABLE public.communities
  ADD COLUMN IF NOT EXISTS logo_key TEXT,
  ADD COLUMN IF NOT EXISTS logo_updated_at TIMESTAMPTZ;

-- ---------------------------------------------------------------------------
-- 2. Storage bucket
-- ---------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'community-logos',
  'community-logos',
  TRUE,
  2097152,
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- 3. Ownership helpers
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_community_admin(
  p_community_id UUID,
  p_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.communities c
    WHERE c.id = p_community_id
      AND c.admin_id = p_user_id
  );
$$;

-- Validates the object path `communities/<community uuid>/<random>.<ext>`
-- before checking ownership, so a malformed path cannot raise a cast error.
CREATE OR REPLACE FUNCTION public.is_community_logo_path_owner(
  p_name TEXT,
  p_user_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_community_id UUID;
BEGIN
  IF p_name IS NULL OR p_user_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF p_name !~* '^communities/[0-9a-f-]{36}/[a-z0-9._-]+$' THEN
    RETURN FALSE;
  END IF;

  BEGIN
    v_community_id := split_part(p_name, '/', 2)::uuid;
  EXCEPTION WHEN OTHERS THEN
    RETURN FALSE;
  END;

  RETURN public.is_community_admin(v_community_id, p_user_id);
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Storage RLS
-- ---------------------------------------------------------------------------

DROP POLICY IF EXISTS community_logos_public_read ON storage.objects;
CREATE POLICY community_logos_public_read ON storage.objects
  FOR SELECT USING (bucket_id = 'community-logos');

DROP POLICY IF EXISTS community_logos_host_insert ON storage.objects;
CREATE POLICY community_logos_host_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'community-logos'
    AND public.is_community_logo_path_owner(name, (select auth.uid()))
  );

DROP POLICY IF EXISTS community_logos_host_update ON storage.objects;
CREATE POLICY community_logos_host_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'community-logos'
    AND public.is_community_logo_path_owner(name, (select auth.uid()))
  )
  WITH CHECK (
    bucket_id = 'community-logos'
    AND public.is_community_logo_path_owner(name, (select auth.uid()))
  );

DROP POLICY IF EXISTS community_logos_host_delete ON storage.objects;
CREATE POLICY community_logos_host_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'community-logos'
    AND public.is_community_logo_path_owner(name, (select auth.uid()))
  );

-- ---------------------------------------------------------------------------
-- 5. File metadata kind
-- ---------------------------------------------------------------------------

DO $$
BEGIN
  IF to_regclass('public.file_metadata') IS NOT NULL THEN
    ALTER TABLE public.file_metadata
      DROP CONSTRAINT IF EXISTS chk_file_metadata_kind;
    ALTER TABLE public.file_metadata
      ADD CONSTRAINT chk_file_metadata_kind
      CHECK (kind IN ('avatar', 'evidence', 'tournament_document', 'community_logo'));
  END IF;
END $$;