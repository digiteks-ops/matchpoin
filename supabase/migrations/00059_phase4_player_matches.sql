-- ============================================================================
-- MATCHPOIN — Migration 00059: pemain biasa membuat pertandingan + tantangan
-- Run in: Supabase Dashboard -> SQL Editor (after 00058).
-- Idempotent and safe for existing data.
--
-- Isi:
--   1. join_match diperbarui: menolak pertandingan yang sudah lewat/expired dan
--      menegakkan rentang rating (min_rating/max_rating) di server.
--   2. expire_stale_challenges: menandai tantangan yang tidak diterima sampai
--      jadwal lewat sebagai `expired` (dipanggil cron + saat data dibaca).
--   3. Indeks untuk pemindaian tantangan yang akan kedaluwarsa.
--
-- Tidak ada data yang dihapus. Rentang rating hanya menolak permohonan baru;
-- peserta yang sudah ada tidak disentuh.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. join_match: rentang rating + jadwal lewat
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_match(
  p_match_id UUID,
  p_team INTEGER DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_match RECORD;
  v_existing RECORD;
  v_existing_status TEXT;
  v_category TEXT;
  v_max INTEGER;
  v_max_rows INTEGER;
  v_per_team INTEGER;
  v_t1 INTEGER := 0;   -- confirmed/invited on the host side
  v_t2 INTEGER := 0;   -- confirmed/invited on the opponent side
  v_total INTEGER := 0;
  v_active INTEGER := 0;
  v_want_team INTEGER;
  v_target INTEGER;
  v_min_rating INTEGER;
  v_max_rating INTEGER;
  v_rating INTEGER;
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'unauthorized',
      'message', 'Anda harus masuk untuk bergabung.');
  END IF;

  SELECT id, organizer_id, status, metadata, max_players, match_date, start_time
    INTO v_match
    FROM public.matches
   WHERE id = p_match_id
   FOR UPDATE;

  IF v_match.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'not_found',
      'message', 'Pertandingan tidak ditemukan.');
  END IF;

  IF v_match.organizer_id = v_uid THEN
    RETURN jsonb_build_object('success', false, 'reason', 'organizer',
      'message', 'Anda adalah penyelenggara pertandingan ini.');
  END IF;

  IF v_match.status = 'cancelled' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'cancelled',
      'message', 'Pertandingan ini telah dibatalkan.');
  END IF;

  IF v_match.status = 'expired' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'expired',
      'message', 'Tantangan ini sudah kedaluwarsa.');
  END IF;

  IF v_match.status = 'declined' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'declined',
      'message', 'Tantangan ini sudah ditolak oleh lawan.');
  END IF;

  IF v_match.status = 'completed' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'completed',
      'message', 'Pertandingan ini telah selesai.');
  END IF;

  IF v_match.status = 'in_progress' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'in_progress',
      'message', 'Pertandingan ini sedang berlangsung.');
  END IF;

  IF v_match.status = 'full' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'full',
      'message', 'Slot pertandingan sudah penuh.');
  END IF;

  -- Jadwal yang sudah lewat tidak boleh menerima permohonan baru.
  IF (v_match.match_date + v_match.start_time) < (now() AT TIME ZONE 'Asia/Makassar') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'past',
      'message', 'Jadwal pertandingan ini sudah lewat.');
  END IF;

  -- Rentang rating (opsional, disimpan di metadata oleh createOpenMatch).
  v_min_rating := COALESCE(NULLIF(v_match.metadata ->> 'min_rating', '')::INTEGER, 0);
  v_max_rating := COALESCE(NULLIF(v_match.metadata ->> 'max_rating', '')::INTEGER, 9999);
  SELECT COALESCE(current_rating, 1000)::INTEGER
    INTO v_rating
    FROM public.player_ratings
   WHERE user_id = v_uid;
  v_rating := COALESCE(v_rating, 1000);
  IF v_rating < v_min_rating OR v_rating > v_max_rating THEN
    RETURN jsonb_build_object(
      'success', false,
      'reason', 'rating_range',
      'message', format(
        'MPR Anda (%s) di luar rentang pertandingan ini (%s-%s).',
        v_rating, v_min_rating, v_max_rating
      )
    );
  END IF;

  v_category := COALESCE(v_match.metadata ->> 'category', 'mens_singles');
  v_max := CASE WHEN v_category LIKE '%doubles%' THEN 4 ELSE 2 END;
  v_per_team := v_max / 2;
  -- matches.max_players stores the logical capacity (2 or 4). Use a separate
  -- headroom for pending applications so they can exceed the logical capacity.
  v_max_rows := v_max + 2;

  v_want_team := CASE WHEN p_team IN (1, 2) THEN p_team ELSE NULL END;

  SELECT id, metadata
    INTO v_existing
    FROM public.match_participants
   WHERE match_id = p_match_id
     AND user_id = v_uid
     AND left_at IS NULL
   FOR UPDATE;

  IF v_existing.id IS NOT NULL THEN
    v_existing_status := COALESCE(v_existing.metadata ->> 'status', 'confirmed');
    IF v_existing_status IN ('confirmed', 'invited', 'pending') THEN
      RETURN jsonb_build_object('success', false, 'reason', 'duplicate',
        'message', 'Anda sudah terdaftar atau sedang menunggu persetujuan pada pertandingan ini.');
    END IF;
  END IF;

  -- Capacity is based on confirmed/invited rows only. Pending requests never
  -- reserve a playing slot, so other players can still apply.
  SELECT
    count(*) FILTER (WHERE COALESCE(mp.team, 1) <> 2),
    count(*) FILTER (WHERE COALESCE(mp.team, 1) = 2),
    count(*)
  INTO v_t1, v_t2, v_total
  FROM public.match_participants mp
  WHERE mp.match_id = p_match_id
    AND mp.left_at IS NULL
    AND (
      mp.is_organizer
      OR COALESCE(mp.metadata ->> 'status', 'confirmed') IN ('confirmed', 'invited')
    );

  IF v_total >= v_max THEN
    RETURN jsonb_build_object('success', false, 'reason', 'full',
      'message', 'Slot pertandingan sudah penuh.');
  END IF;

  -- Headroom guard: limits how many applications (including pending) a match
  -- can accumulate, but it is never used to treat a pending request as if it
  -- had already filled a playing slot.
  SELECT count(*)
    INTO v_active
    FROM public.match_participants mp
   WHERE mp.match_id = p_match_id
     AND mp.left_at IS NULL
     AND (
       mp.is_organizer
       OR COALESCE(mp.metadata ->> 'status', 'confirmed') IN ('confirmed', 'invited', 'pending')
     );

  IF v_active >= v_max_rows THEN
    RETURN jsonb_build_object('success', false, 'reason', 'full',
      'message', 'Permohonan untuk pertandingan ini sudah penuh.');
  END IF;

  IF v_max = 2 THEN
    IF v_want_team = 1 THEN
      RETURN jsonb_build_object('success', false, 'reason', 'full',
        'message', 'Pertandingan tunggal tidak memiliki slot tim host.');
    END IF;
    IF v_t2 >= 1 THEN
      RETURN jsonb_build_object('success', false, 'reason', 'full',
        'message', 'Slot lawan sudah terisi.');
    END IF;
    v_target := 2;
  ELSE
    IF v_want_team = 1 THEN
      IF v_t1 >= v_per_team THEN
        RETURN jsonb_build_object('success', false, 'reason', 'full',
          'message', 'Tim host sudah penuh.');
      END IF;
      v_target := 1;
    ELSIF v_want_team = 2 THEN
      IF v_t2 >= v_per_team THEN
        RETURN jsonb_build_object('success', false, 'reason', 'full',
          'message', 'Tim lawan sudah penuh.');
      END IF;
      v_target := 2;
    ELSE
      IF v_t2 < v_per_team THEN
        v_target := 2;
      ELSIF v_t1 < v_per_team THEN
        v_target := 1;
      ELSE
        RETURN jsonb_build_object('success', false, 'reason', 'full',
          'message', 'Slot pertandingan sudah penuh.');
      END IF;
    END IF;
  END IF;

  IF v_existing.id IS NOT NULL THEN
    UPDATE public.match_participants
       SET metadata = jsonb_build_object('status', 'pending', 'joined_via', 'open_match'),
           team = v_target,
           confirmed_at = NULL
     WHERE id = v_existing.id;
  ELSE
    INSERT INTO public.match_participants (
      match_id, user_id, is_organizer, team, metadata, confirmed_at
    ) VALUES (
      p_match_id, v_uid, false, v_target,
      jsonb_build_object('status', 'pending', 'joined_via', 'open_match'),
      NULL
    );
  END IF;

  RETURN jsonb_build_object(
    'success', true,
    'status', 'pending',
    'team', v_target,
    'message', 'Permohonan terkirim. Menunggu persetujuan host.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_match(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_match(UUID, INTEGER) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. expire_stale_challenges
--    Dipanggil oleh cron (service role) dan saat halaman tantangan dibuka.
--    Idempotent: hanya memproses baris yang masih `open` + is_challenge.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.expire_stale_challenges(p_limit INTEGER DEFAULT 100)
RETURNS SETOF UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row RECORD;
BEGIN
  FOR v_row IN
    SELECT m.id
      FROM public.matches m
     WHERE m.status = 'open'
       AND m.is_challenge = TRUE
       AND (m.match_date + m.start_time) < (now() AT TIME ZONE 'Asia/Makassar')
       AND EXISTS (
         SELECT 1
           FROM public.match_participants mp
          WHERE mp.match_id = m.id
            AND mp.left_at IS NULL
            AND COALESCE(mp.metadata ->> 'status', '') = 'invited'
       )
     ORDER BY m.match_date, m.start_time
     LIMIT GREATEST(COALESCE(p_limit, 100), 1)
     FOR UPDATE OF m
  LOOP
    UPDATE public.match_participants
       SET metadata = COALESCE(metadata, '{}'::JSONB)
           || jsonb_build_object('status', 'expired', 'expired_at', now()),
           left_at = now()
     WHERE match_id = v_row.id
       AND left_at IS NULL
       AND COALESCE(metadata ->> 'status', '') = 'invited';

    UPDATE public.matches
       SET status = 'expired'::public.match_status,
           expired_at = now(),
           updated_at = now(),
           metadata = COALESCE(metadata, '{}'::JSONB)
             || jsonb_build_object('status_reason', 'challenge_expired')
     WHERE id = v_row.id;

    RETURN NEXT v_row.id;
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.expire_stale_challenges(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_challenges(INTEGER) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_matches_challenge_expiry
  ON public.matches (match_date, start_time)
  WHERE status = 'open' AND is_challenge = TRUE;

COMMIT;
