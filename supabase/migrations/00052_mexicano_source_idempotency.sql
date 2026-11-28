-- ============================================================================
-- MATCHPOIN - Migration 00052: idempotency for Mexicano score submissions
-- Run in: Supabase Dashboard -> SQL Editor (after 00051).
-- Idempotent and safe to re-run.
--
-- The host-record service validates players from all MATCHPOIN accounts for
-- source = 'mexicano' and uses source_id as an idempotency key. This unique
-- index makes the check atomic so concurrent submissions cannot create
-- duplicate match rows.
-- ============================================================================

BEGIN;

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS source TEXT,
  ADD COLUMN IF NOT EXISTS source_id TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_matches_source_id
  ON public.matches (organizer_id, source, source_id)
  WHERE source_id IS NOT NULL;

COMMIT;