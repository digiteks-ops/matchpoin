-- 00073: Player EXP & Level system.
--
-- Every confirmed, valid match result awards +20 EXP to every eligible player
-- (including the host/organizer). EXP is fully separate from the MPR tennis
-- rating: it never touches rating, matchmaking, or rating_history.
--
-- Anti-farming guarantees:
--   * `match_exp_awards` is an append-only ledger with UNIQUE (match_id, user_id),
--     so a player can only ever be awarded once per match. Re-confirming a result,
--     flipping statuses (disputed -> confirmed -> disputed -> confirmed), or
--     re-inserting the result row can never award EXP twice.
--   * The ledger has no client write path (RLS enabled, no INSERT/UPDATE/DELETE
--     policies); only the SECURITY DEFINER award function can write it.
--   * Walkover results and cancelled matches are not valid results: no EXP.
--
-- Level curve (computed in app code, mirrored in src/lib/players/exp-level-core.mjs):
--   level 1 at 0 EXP, level 2 at 100 EXP (5 matches), level 3 at 300 EXP (+200),
--   level L at 50 * L * (L - 1) EXP; the per-level requirement grows by 100 EXP
--   each level up to level 100 (495,000 EXP).

-- 1. Award ledger: one row per (match, player), proof that EXP was granted.
CREATE TABLE IF NOT EXISTS public.match_exp_awards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  exp_amount INTEGER NOT NULL DEFAULT 20 CHECK (exp_amount > 0),
  awarded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ux_match_exp_awards_match_user UNIQUE (match_id, user_id)
);

CREATE INDEX IF NOT EXISTS ix_match_exp_awards_user
  ON public.match_exp_awards (user_id);

-- 2. Running total per player. Level is derived from total_exp, never stored,
--    so the curve can be tuned without data migration.
CREATE TABLE IF NOT EXISTS public.player_exp (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  total_exp BIGINT NOT NULL DEFAULT 0 CHECK (total_exp >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_player_exp_updated_at ON public.player_exp;
CREATE TRIGGER trg_player_exp_updated_at
  BEFORE UPDATE ON public.player_exp
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- 3. RLS: EXP totals and the ledger are public read (like ratings); there is
--    deliberately NO client write policy on either table.
ALTER TABLE public.player_exp ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.match_exp_awards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "player_exp is publicly readable" ON public.player_exp;
CREATE POLICY "player_exp is publicly readable"
  ON public.player_exp FOR SELECT
  TO anon, authenticated, service_role
  USING (true);

DROP POLICY IF EXISTS "match_exp_awards is readable" ON public.match_exp_awards;
CREATE POLICY "match_exp_awards is readable"
  ON public.match_exp_awards FOR SELECT
  TO anon, authenticated, service_role
  USING (true);

-- 4. Idempotent award function. Safe to call any number of times for the same
--    match: only ledger rows that were actually inserted add EXP.
CREATE OR REPLACE FUNCTION public.award_match_exp(p_match_id UUID)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_status TEXT;
  v_walkover BOOLEAN;
BEGIN
  SELECT mr.status,
         COALESCE(mr.is_walkover, FALSE)
           OR COALESCE(mr.metadata->>'is_walkover', '') = 'true'
    INTO v_status, v_walkover
    FROM public.match_results mr
   WHERE mr.match_id = p_match_id;

  -- Only a confirmed, non-walkover result is a valid result.
  IF NOT FOUND OR v_status IS DISTINCT FROM 'confirmed' OR v_walkover THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.matches m
     WHERE m.id = p_match_id AND m.status = 'cancelled'
  ) THEN
    RETURN;
  END IF;

  -- Eligible players: confirmed participants and the host/organizer, excluding
  -- anyone who left or was removed (same roster rule the MPR rating uses).
  WITH awarded AS (
    INSERT INTO public.match_exp_awards (match_id, user_id, exp_amount)
    SELECT p_match_id, mp.user_id, 20
      FROM public.match_participants mp
     WHERE mp.match_id = p_match_id
       AND mp.left_at IS NULL
       AND (mp.is_organizer OR COALESCE(mp.metadata->>'status', '') = 'confirmed')
    ON CONFLICT (match_id, user_id) DO NOTHING
    RETURNING user_id, exp_amount
  )
  INSERT INTO public.player_exp (user_id, total_exp, updated_at)
  SELECT a.user_id, SUM(a.exp_amount), now()
    FROM awarded a
   GROUP BY a.user_id
  ON CONFLICT (user_id) DO UPDATE
     SET total_exp = public.player_exp.total_exp + EXCLUDED.total_exp,
         updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.award_match_exp(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.award_match_exp(UUID) TO authenticated, service_role;

-- 5. Trigger: every path that finalizes a result (confirm_match_result,
--    resolve_match_dispute, auto_confirm_due_matches, admin_resolve_match, or
--    any direct UPDATE) converges on match_results.status = 'confirmed'.
CREATE OR REPLACE FUNCTION public.trg_match_results_award_exp()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  PERFORM public.award_match_exp(NEW.match_id);
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_match_results_award_exp ON public.match_results;
CREATE TRIGGER trg_match_results_award_exp
  AFTER INSERT OR UPDATE OF status ON public.match_results
  FOR EACH ROW
  WHEN (NEW.status = 'confirmed')
  EXECUTE FUNCTION public.trg_match_results_award_exp();

-- 6. Backfill: award EXP for results already confirmed before this migration.
--    Idempotent via the ledger, so re-running the migration is safe.
DO $$
DECLARE
  v_row RECORD;
BEGIN
  FOR v_row IN
    SELECT mr.match_id
      FROM public.match_results mr
     WHERE mr.status = 'confirmed'
  LOOP
    PERFORM public.award_match_exp(v_row.match_id);
  END LOOP;
END;
$$;

-- 7. public_players: expose total_exp (level is derived in app code).
--    Same definition as migration 00069 plus the new trailing column.
CREATE OR REPLACE VIEW public.public_players AS
SELECT
  u.id AS user_id,
  COALESCE(p.display_name, u.full_name, 'Pemain MATCHPOIN') AS display_name,
  u.full_name,
  u.avatar_url,
  u.gender,
  u.city_id,
  c.name AS city_name,
  c.province,
  p.bio,
  p.preferred_hand,
  p.backhand,
  p.play_frequency,
  p.preferred_categories,
  p.preferred_times,
  p.self_assessed_level,
  p.playing_since,
  p.completion_score,
  p.allow_invites,
  COALESCE(p.show_rating, TRUE) AS show_rating,
  COALESCE(r.current_rating, 1000) AS current_rating,
  COALESCE(r.peak_rating, 1000) AS peak_rating,
  COALESCE(r.matches_played, 0) AS matches_played,
  COALESCE(r.wins, 0) AS wins,
  COALESCE(r.losses, 0) AS losses,
  COALESCE(r.draws, 0) AS draws,
  COALESCE(r.initial_rating, 1000) AS initial_rating,
  COALESCE(r.valid_match_count, 0) AS valid_match_count,
  p.profile_visibility,
  p.is_verified_player,
  p.last_seen_at,
  p.is_dummy,
  p.updated_at,
  COALESCE(e.total_exp, 0)::BIGINT AS total_exp
FROM public.users u
JOIN public.player_profiles p ON p.user_id = u.id
LEFT JOIN public.player_ratings r ON r.user_id = u.id
LEFT JOIN public.cities c ON c.id = u.city_id
LEFT JOIN public.player_exp e ON e.user_id = u.id
WHERE p.is_profile_public = TRUE
  AND p.profile_visibility = 'public'
  AND NOT EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles ro ON ro.id = ur.role_id
    WHERE ur.user_id = u.id
      AND ur.revoked_at IS NULL
      AND ro.code IN ('admin', 'super_admin')
  );

GRANT SELECT ON public.public_players TO anon, authenticated, service_role;
