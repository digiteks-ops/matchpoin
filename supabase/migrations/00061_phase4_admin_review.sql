-- ============================================================================
-- MATCHPOIN — Migration 00061: admin review, rating reversal, atomic rating batch
-- Run in: Supabase Dashboard -> SQL Editor (after 00060).
-- Idempotent and safe for existing data.
--
-- Isi:
--   1. Nilai notification_type baru (tantangan kedaluwarsa, hasil dikirim,
--      hasil diselesaikan admin).
--   2. rating_history: kolom pembalikan (reversed_at/reversed_by/reversal_reason)
--      + unique index parsial supaya rating yang sudah dibatalkan bisa dihitung
--      ulang tanpa menimpa riwayat lama.
--   3. apply_match_rating_change: tetap idempoten, kini hanya bentrok dengan
--      baris rating_history yang BELUM dibatalkan.
--   4. apply_match_rating_changes: menerapkan semua perubahan rating satu
--      pertandingan dalam SATU transaksi database.
--   5. admin_reverse_match_ratings + admin_resolve_match: admin dapat
--      mengonfirmasi, mengganti pemenang, atau membatalkan (void) pertandingan
--      beserta pembalikan rating dan audit log.
--
-- Tidak ada baris yang dihapus. Pembalikan rating hanya mengubah baris
-- rating_history yang masih aktif dan mengembalikan delta ke player_ratings.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Notification enum values
-- ---------------------------------------------------------------------------
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'challenge_expired';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'result_submitted';
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'result_resolved';

-- ---------------------------------------------------------------------------
-- 2. rating_history: reversal columns + partial unique index
-- ---------------------------------------------------------------------------
ALTER TABLE public.rating_history
  ADD COLUMN IF NOT EXISTS reversed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reversed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reversal_reason TEXT;

COMMENT ON COLUMN public.rating_history.reversed_at IS
  'Saat perubahan rating ini dibatalkan admin (void/ganti pemenang). Baris tetap disimpan sebagai audit.';
COMMENT ON COLUMN public.rating_history.reversal_reason IS
  'Alasan admin saat membatalkan perubahan rating.';

-- Unique index lama memblokir penerapan ulang setelah pembalikan.
DROP INDEX IF EXISTS public.ux_rating_history_match_user;
CREATE UNIQUE INDEX IF NOT EXISTS ux_rating_history_match_user_active
  ON public.rating_history (match_id, user_id)
  WHERE reversed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rating_history_reversed
  ON public.rating_history (match_id)
  WHERE reversed_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. apply_match_rating_change (single player) — partial conflict target
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_match_rating_change(
  p_user_id UUID,
  p_match_id UUID,
  p_old_rating NUMERIC,
  p_new_rating NUMERIC,
  p_rating_change NUMERIC,
  p_change_reason TEXT,
  p_match_result TEXT,
  p_opponent_id UUID,
  p_opponent_rating NUMERIC,
  p_matches_played INTEGER,
  p_wins INTEGER,
  p_losses INTEGER,
  p_draws INTEGER,
  p_peak_rating NUMERIC
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_old_rating IS NULL OR p_new_rating IS NULL OR p_new_rating > 99999 THEN
    RAISE EXCEPTION 'MPR rating tidak valid (maksimal 99999)';
  END IF;

  INSERT INTO public.rating_history (
    user_id,
    match_id,
    old_rating,
    new_rating,
    change_reason,
    match_result,
    opponent_id,
    opponent_rating,
    algorithm_version
  ) VALUES (
    p_user_id,
    p_match_id,
    p_old_rating,
    p_new_rating,
    p_change_reason,
    p_match_result,
    p_opponent_id,
    p_opponent_rating,
    2
  )
  ON CONFLICT (match_id, user_id) WHERE reversed_at IS NULL DO NOTHING;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  UPDATE public.player_ratings
  SET current_rating = p_new_rating,
      peak_rating = GREATEST(peak_rating, p_peak_rating, p_new_rating),
      matches_played = p_matches_played,
      wins = p_wins,
      losses = p_losses,
      draws = p_draws,
      last_match_at = now(),
      last_rating_change_at = now(),
      updated_at = now()
  WHERE user_id = p_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Player rating row not found for %', p_user_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_match_rating_change(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, UUID, NUMERIC, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_match_rating_change(UUID, UUID, NUMERIC, NUMERIC, NUMERIC, TEXT, TEXT, UUID, NUMERIC, INTEGER, INTEGER, INTEGER, INTEGER, NUMERIC) TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. apply_match_rating_changes (batch, one transaction)
--    p_changes: JSON array of objects:
--    { user_id, old_rating, new_rating, change_reason, match_result,
--      opponent_id, opponent_rating, matches_played, wins, losses, draws,
--      peak_rating }
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_match_rating_changes(
  p_match_id UUID,
  p_changes JSONB
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item JSONB;
  v_applied INTEGER := 0;
  v_user_id UUID;
  v_match_result TEXT;
  v_old NUMERIC;
  v_new NUMERIC;
  v_peak NUMERIC;
BEGIN
  IF p_match_id IS NULL OR p_changes IS NULL OR jsonb_typeof(p_changes) <> 'array' THEN
    RAISE EXCEPTION 'Perubahan rating tidak valid.';
  END IF;

  -- Idempoten: bila sudah ada baris aktif untuk match ini, tidak ada yang
  -- diterapkan. Semua dalam satu transaksi, jadi dua pemanggilan bersamaan
  -- tetap menghasilkan satu set perubahan saja.
  IF EXISTS (
    SELECT 1 FROM public.rating_history
    WHERE match_id = p_match_id AND reversed_at IS NULL
  ) THEN
    RETURN 0;
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_changes)
  LOOP
    v_user_id := NULLIF(v_item->>'user_id', '')::UUID;
    v_match_result := COALESCE(NULLIF(v_item->>'match_result', ''), 'draw');
    v_old := COALESCE((v_item->>'old_rating')::NUMERIC, 0);
    v_new := (v_item->>'new_rating')::NUMERIC;
    v_peak := COALESCE((v_item->>'peak_rating')::NUMERIC, v_new);

    IF v_user_id IS NULL OR v_new IS NULL OR v_new > 99999 THEN
      RAISE EXCEPTION 'Perubahan rating tidak valid untuk pemain %.', COALESCE(v_user_id::TEXT, '?');
    END IF;
    IF v_match_result NOT IN ('win', 'loss', 'draw') THEN
      RAISE EXCEPTION 'Hasil pertandingan tidak valid: %', v_match_result;
    END IF;

    INSERT INTO public.rating_history (
      user_id,
      match_id,
      old_rating,
      new_rating,
      change_reason,
      match_result,
      opponent_id,
      opponent_rating,
      algorithm_version
    ) VALUES (
      v_user_id,
      p_match_id,
      v_old,
      v_new,
      COALESCE(NULLIF(v_item->>'change_reason', ''), 'match_confirmed'),
      v_match_result,
      NULLIF(v_item->>'opponent_id', '')::UUID,
      NULLIF(v_item->>'opponent_rating', '')::NUMERIC,
      2
    )
    ON CONFLICT (match_id, user_id) WHERE reversed_at IS NULL DO NOTHING;

    IF FOUND THEN
      UPDATE public.player_ratings
      SET current_rating = v_new,
          peak_rating = GREATEST(peak_rating, v_peak, v_new),
          matches_played = COALESCE((v_item->>'matches_played')::INTEGER, matches_played),
          wins = COALESCE((v_item->>'wins')::INTEGER, wins),
          losses = COALESCE((v_item->>'losses')::INTEGER, losses),
          draws = COALESCE((v_item->>'draws')::INTEGER, draws),
          last_match_at = now(),
          last_rating_change_at = now(),
          updated_at = now()
      WHERE user_id = v_user_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Baris rating pemain % tidak ditemukan.', v_user_id;
      END IF;

      v_applied := v_applied + 1;
    END IF;
  END LOOP;

  RETURN v_applied;
END;
$$;

REVOKE ALL ON FUNCTION public.apply_match_rating_changes(UUID, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.apply_match_rating_changes(UUID, JSONB) TO authenticated;

-- ---------------------------------------------------------------------------
-- 5. admin_reverse_match_ratings
--    Mengembalikan delta rating aktif ke player_ratings dan menandai baris
--    rating_history sebagai dibatalkan. Idempoten.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_reverse_match_ratings(
  p_match_id UUID,
  p_reason TEXT
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row RECORD;
  v_reversed INTEGER := 0;
  v_delta NUMERIC;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Hanya Admin yang dapat membatalkan rating.';
  END IF;

  FOR v_row IN
    SELECT id, user_id, old_rating, new_rating, match_result
      FROM public.rating_history
     WHERE match_id = p_match_id
       AND reversed_at IS NULL
     FOR UPDATE
  LOOP
    v_delta := v_row.new_rating - v_row.old_rating;

    UPDATE public.player_ratings
    SET current_rating = current_rating - v_delta,
        matches_played = GREATEST(0, matches_played - 1),
        wins = GREATEST(0, wins - CASE WHEN v_row.match_result = 'win' THEN 1 ELSE 0 END),
        losses = GREATEST(0, losses - CASE WHEN v_row.match_result = 'loss' THEN 1 ELSE 0 END),
        draws = GREATEST(0, draws - CASE WHEN v_row.match_result = 'draw' THEN 1 ELSE 0 END),
        last_rating_change_at = now(),
        updated_at = now()
    WHERE user_id = v_row.user_id;

    UPDATE public.rating_history
    SET reversed_at = now(),
        reversed_by = v_uid,
        reversal_reason = COALESCE(NULLIF(p_reason, ''), 'Dibatalkan oleh admin')
    WHERE id = v_row.id;

    v_reversed := v_reversed + 1;
  END LOOP;

  RETURN v_reversed;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_reverse_match_ratings(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_reverse_match_ratings(UUID, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 6. admin_resolve_match
--    p_action: 'confirm' | 'void' | 'change_winner'
--    - confirm: menyelesaikan sanggahan / mengonfirmasi hasil yang menunggu.
--    - void: membatalkan pertandingan + membalik rating yang sudah diterapkan.
--    - change_winner: mengganti pemenang (dan skor opsional) + membalik rating
--      lama; service akan menerapkan rating baru setelah RPC ini.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_resolve_match(
  p_match_id UUID,
  p_action TEXT,
  p_winner_team INTEGER DEFAULT NULL,
  p_team1_score INTEGER DEFAULT NULL,
  p_team2_score INTEGER DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_match RECORD;
  v_result RECORD;
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_old_status TEXT;
  v_reversed INTEGER := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Hanya Admin yang dapat meninjau hasil pertandingan.';
  END IF;
  IF p_action NOT IN ('confirm', 'void', 'change_winner') THEN
    RAISE EXCEPTION 'Keputusan admin tidak valid.';
  END IF;

  SELECT id, organizer_id, status, metadata, match_date, start_time
    INTO v_match FROM public.matches WHERE id = p_match_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pertandingan tidak ditemukan.';
  END IF;

  SELECT id, status, winner_team, team1_score, team2_score, submitted_by
    INTO v_result FROM public.match_results
   WHERE match_id = p_match_id
   ORDER BY submitted_at DESC NULLS LAST
   LIMIT 1
   FOR UPDATE;

  IF v_result.id IS NULL AND p_action <> 'void' THEN
    RAISE EXCEPTION 'Belum ada hasil pertandingan yang dapat ditinjau.';
  END IF;

  v_old_status := v_match.status;

  IF p_action = 'confirm' THEN
    IF v_result.status = 'confirmed' THEN
      RETURN jsonb_build_object('success', true, 'already', true, 'action', p_action);
    END IF;
    IF v_result.status NOT IN ('pending', 'disputed', 'under_review', 'rejected') THEN
      RAISE EXCEPTION 'Hasil tidak dapat dikonfirmasi dari status %.', v_result.status;
    END IF;

    UPDATE public.match_results
    SET status = 'confirmed',
        confirmed_at = now(),
        resolved_at = now(),
        resolved_by = v_uid,
        resolution_notes = COALESCE(v_reason, 'Dikonfirmasi oleh admin'),
        metadata = COALESCE(metadata, '{}'::JSONB)
          || jsonb_build_object('status_reason', COALESCE(v_reason, 'admin_confirmed'), 'resolution_reason', v_reason)
    WHERE id = v_result.id;

    UPDATE public.matches
    SET status = 'confirmed',
        result_confirmed_at = now(),
        dispute_resolved_at = now(),
        metadata = COALESCE(metadata, '{}'::JSONB)
          || jsonb_build_object('status_reason', COALESCE(v_reason, 'admin_confirmed'))
    WHERE id = p_match_id;

    UPDATE public.disputes
    SET status = 'resolved',
        resolution = COALESCE(v_reason, 'admin_confirmed'),
        resolved_by = v_uid,
        resolved_at = now()
    WHERE match_id = p_match_id AND status = 'open';

  ELSIF p_action = 'void' THEN
    v_reversed := public.admin_reverse_match_ratings(p_match_id, COALESCE(v_reason, 'Pertandingan dibatalkan admin'));

    IF v_result.id IS NOT NULL THEN
      UPDATE public.match_results
      SET status = 'rejected',
          resolved_at = now(),
          resolved_by = v_uid,
          resolution_notes = COALESCE(v_reason, 'Pertandingan dibatalkan admin'),
          metadata = COALESCE(metadata, '{}'::JSONB)
            || jsonb_build_object('status_reason', COALESCE(v_reason, 'admin_void'), 'voided', TRUE)
      WHERE id = v_result.id;
    END IF;

    UPDATE public.matches
    SET status = 'cancelled',
        cancellation_reason = COALESCE(v_reason, 'Pertandingan dibatalkan admin'),
        cancelled_at = now(),
        cancelled_by = v_uid,
        dispute_resolved_at = now(),
        metadata = COALESCE(metadata, '{}'::JSONB)
          || jsonb_build_object('status_reason', COALESCE(v_reason, 'admin_void'), 'voided', TRUE)
    WHERE id = p_match_id;

    UPDATE public.disputes
    SET status = 'rejected',
        resolution = COALESCE(v_reason, 'admin_void'),
        resolved_by = v_uid,
        resolved_at = now()
    WHERE match_id = p_match_id AND status = 'open';

  ELSE -- change_winner
    IF p_winner_team NOT IN (1, 2) THEN
      RAISE EXCEPTION 'Pemenang baru tidak valid.';
    END IF;

    v_reversed := public.admin_reverse_match_ratings(p_match_id, COALESCE(v_reason, 'Pemenang diubah admin'));

    UPDATE public.match_results
    SET winner_team = p_winner_team,
        team1_score = COALESCE(p_team1_score, team1_score),
        team2_score = COALESCE(p_team2_score, team2_score),
        status = 'confirmed',
        confirmed_at = now(),
        resolved_at = now(),
        resolved_by = v_uid,
        resolution_notes = COALESCE(v_reason, 'Pemenang diubah admin'),
        metadata = COALESCE(metadata, '{}'::JSONB)
          || jsonb_build_object('status_reason', COALESCE(v_reason, 'admin_change_winner'), 'resolution_reason', v_reason)
    WHERE id = v_result.id;

    UPDATE public.matches
    SET status = 'confirmed',
        result_confirmed_at = now(),
        dispute_resolved_at = now(),
        metadata = COALESCE(metadata, '{}'::JSONB)
          || jsonb_build_object('status_reason', COALESCE(v_reason, 'admin_change_winner'))
    WHERE id = p_match_id;

    UPDATE public.disputes
    SET status = 'resolved',
        resolution = COALESCE(v_reason, 'admin_change_winner'),
        resolved_by = v_uid,
        resolved_at = now()
    WHERE match_id = p_match_id AND status = 'open';
  END IF;

  INSERT INTO public.audit_logs (
    actor_id, action, entity_type, entity_id, old_status, new_status, reason, metadata
  ) VALUES (
    v_uid,
    'admin_resolve_match',
    'matches',
    p_match_id,
    v_old_status,
    CASE p_action WHEN 'void' THEN 'cancelled' ELSE 'confirmed' END,
    v_reason,
    jsonb_build_object(
      'action', p_action,
      'winner_team', p_winner_team,
      'reversed_rating_rows', v_reversed
    )
  );

  RETURN jsonb_build_object(
    'success', true,
    'action', p_action,
    'reversed_rating_rows', v_reversed
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_resolve_match(UUID, TEXT, INTEGER, INTEGER, INTEGER, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_resolve_match(UUID, TEXT, INTEGER, INTEGER, INTEGER, TEXT) TO authenticated;

-- ---------------------------------------------------------------------------
-- 7. Indexes for the admin review queue
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_matches_disputed_review
  ON public.matches (status, dispute_raised_at DESC)
  WHERE status = 'disputed';

CREATE INDEX IF NOT EXISTS idx_match_results_review
  ON public.match_results (status, submitted_at DESC)
  WHERE status IN ('pending', 'disputed', 'under_review');

COMMIT;
