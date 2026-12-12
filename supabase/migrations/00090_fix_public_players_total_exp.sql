-- 00090: Restore `public_players.total_exp` on production.
--
-- Context (audit follow-up 2026-12-09):
--   Migration 00073 creates `public.player_exp` / `public.match_exp_awards`
--   and redefines `public_players` with a trailing `total_exp` column. On the
--   live database the tables exist and `player_exp` already holds rows, but the
--   view was never recreated, so `public_players` is missing `total_exp`.
--
--   Because the app selects `total_exp` on the hot read paths (/players,
--   /leaderboard, chat search), every request currently fails once and then
--   retries without the column. That doubles database round-trips and writes an
--   error on each request. This migration makes the view match the application
--   contract, so the fallback path is no longer exercised.
--
-- Safety:
--   * `CREATE OR REPLACE VIEW` may append columns; every existing column keeps
--     its name, type, and position, and `total_exp` is appended last.
--   * Idempotent: re-running produces the same definition.
--   * Requires the objects created by 00073 (`player_exp`, `match_exp_awards`),
--     which are already present on production.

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

COMMENT ON VIEW public.public_players IS
  'Public player directory. total_exp restored by 00090 (audit follow-up 2026-12-09).';
