-- ============================================================================
-- MATCHPOIN — Migration 00055: ranked vs unranked (casual) matches
-- Run in: Supabase Dashboard -> SQL Editor (after 00054).
-- Idempotent and safe to re-run.
--
-- Rules:
--   * Any player may create a match. A player-created match is casual and MUST
--     NOT change MPR.
--   * Only results entered by an approved host (host/admin/super admin) are
--     "ranked" and may change MPR.
--
-- Historical ratings are NOT recalculated. Existing matches that already
-- produced rating_history rows are labelled ranked so the UI matches the data;
-- no player_ratings value is touched.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1. Columns
-- ---------------------------------------------------------------------------
ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS is_ranked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS ranked_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS ranked_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_matches_is_ranked ON public.matches (is_ranked);

-- ---------------------------------------------------------------------------
-- 2. Backfill labels (no recalculation)
-- ---------------------------------------------------------------------------
-- Matches that already changed rating are ranked by definition.
UPDATE public.matches AS m
SET is_ranked = TRUE,
    ranked_at = COALESCE(m.ranked_at, m.result_confirmed_at, m.created_at)
WHERE m.is_ranked = FALSE
  AND EXISTS (
    SELECT 1 FROM public.rating_history rh WHERE rh.match_id = m.id
  );

-- A match recorded by a host already carried this marker. Keep those ranked so
-- pending host results keep behaving as they did before this migration.
UPDATE public.matches
SET is_ranked = TRUE,
    ranked_at = COALESCE(ranked_at, result_confirmed_at, created_at)
WHERE is_ranked = FALSE
  AND COALESCE(metadata->>'recorded_by_host', 'false') = 'true';

-- ---------------------------------------------------------------------------
-- 3. Guard: clients cannot self-declare a ranked match
-- ---------------------------------------------------------------------------
-- Server-side code (host recording, admin result entry) uses the service role.
-- For service-role requests auth.uid() is NULL, so the flag passes through.
-- Any authenticated client request keeps the stored value: a player can never
-- flip a casual match to ranked by writing the column directly.
CREATE OR REPLACE FUNCTION public.enforce_match_ranked_flag()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_ranked := FALSE;
    NEW.ranked_by := NULL;
    NEW.ranked_at := NULL;
  ELSE
    NEW.is_ranked := OLD.is_ranked;
    NEW.ranked_by := OLD.ranked_by;
    NEW.ranked_at := OLD.ranked_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_match_ranked_flag ON public.matches;
CREATE TRIGGER trg_enforce_match_ranked_flag
  BEFORE INSERT OR UPDATE ON public.matches
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_match_ranked_flag();