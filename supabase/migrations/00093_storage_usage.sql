-- ============================================================================
-- 00093 - Storage usage aggregate for the super admin capacity warning
-- ============================================================================
-- Supabase Storage keeps object metadata in `storage.objects`, but that schema
-- is not exposed through PostgREST. This SECURITY DEFINER function aggregates
-- bucket usage on the server so the admin dashboard can warn before the
-- storage quota is exhausted.
--
-- Execute is restricted to service_role; the dashboard calls it with the
-- server-only service role client.
-- Idempotent: CREATE OR REPLACE plus repeated grants.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.storage_usage()
RETURNS TABLE (
  bucket_id text,
  object_count bigint,
  total_bytes bigint
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    o.bucket_id,
    COUNT(*)::bigint AS object_count,
    COALESCE(SUM(NULLIF(o.metadata->>'size', '')::bigint), 0)::bigint AS total_bytes
  FROM storage.objects AS o
  GROUP BY o.bucket_id
  ORDER BY total_bytes DESC;
$$;

REVOKE ALL ON FUNCTION public.storage_usage() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.storage_usage() FROM anon;
REVOKE ALL ON FUNCTION public.storage_usage() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.storage_usage() TO service_role;

COMMENT ON FUNCTION public.storage_usage() IS
  'Aggregated storage usage per bucket for the super admin capacity warning.';

COMMIT;