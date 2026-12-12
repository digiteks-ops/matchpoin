-- ============================================================================
-- 00076: join_match — rentang MPR host adalah REKOMENDASI, bukan gerbang.
--
-- Audit 2026-12 (C-4 / P1-2). Aturan produk: rentang MPR yang dipilih host
-- hanya rekomendasi; pemain di luar rentang TETAP boleh mengajukan permintaan
-- partisipasi, dan host yang memutuskan menerima atau menolak. Sebelumnya
-- join_match MENOLAK pemain di luar rentang dengan reason 'rating_range'.
--
-- Perubahan:
--   1. Gate penolakan rating dihapus; pemain di luar rentang masuk sebagai
--      permintaan pending seperti biasa.
--   2. Respons sukses membawa flag `out_of_rating_range` (informatif; klien
--      saat ini mengabaikannya, UI masa depan bisa menampilkan catatan).
--   3. Fallback max_rating disinkronkan dengan produksi: 9999 -> 4999
--      (skala resmi MPR 0-4.999).
--
-- Sisanya identik dengan 00072_fix_join_match_slots.sql (kapasitas, lock
-- FOR UPDATE pada baris match, status pending).
-- ============================================================================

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
  v_kind TEXT;
  v_host_role TEXT;
  v_logical INTEGER;
  v_open_slots INTEGER;
  v_max INTEGER;
  v_max_rows INTEGER;
  v_per_team INTEGER;
  v_host_rows INTEGER := 0;
  v_has_host BOOLEAN := FALSE;
  v_t1 INTEGER := 0;
  v_t2 INTEGER := 0;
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

  SELECT id, organizer_id, status, metadata, max_players, match_date, start_time,
         COALESCE(match_kind, 'single') AS match_kind,
         COALESCE(host_role, 'host_and_play') AS host_role
    INTO v_match
    FROM public.matches
   WHERE id = p_match_id
   FOR UPDATE;

  IF v_match.id IS NULL THEN
    RETURN jsonb_build_object('success', false, 'reason', 'not_found',
      'message', 'Pertandingan tidak ditemukan.');
  END IF;

  v_host_role := v_match.host_role;
  IF v_match.organizer_id = v_uid AND v_host_role <> 'host_only' THEN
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

  IF (v_match.match_date + v_match.start_time) < (now() AT TIME ZONE 'Asia/Makassar') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'past',
      'message', 'Jadwal pertandingan ini sudah lewat.');
  END IF;

  -- Rentang MPR host = REKOMENDASI, bukan gerbang kelayakan (C-4). Pemain di
  -- luar rentang tetap boleh mengajukan permintaan; host yang memutuskan.
  -- Nilai di bawah hanya dipakai untuk flag informatif di respons sukses.
  v_min_rating := COALESCE(NULLIF(v_match.metadata ->> 'min_rating', '')::INTEGER, 0);
  v_max_rating := COALESCE(NULLIF(v_match.metadata ->> 'max_rating', '')::INTEGER, 4999);
  SELECT COALESCE(current_rating, 1000)::INTEGER
    INTO v_rating
    FROM public.player_ratings
   WHERE user_id = v_uid;
  v_rating := COALESCE(v_rating, 1000);

  v_category := COALESCE(v_match.metadata ->> 'category', 'mens_singles');
  v_kind := v_match.match_kind;
  IF v_kind = 'coaching' THEN
    v_logical := 1;
  ELSIF v_category LIKE '%doubles%' OR v_kind = 'double' THEN
    v_logical := 4;
  ELSE
    v_logical := 2;
  END IF;

  SELECT count(*) INTO v_host_rows
    FROM public.match_participants mp
   WHERE mp.match_id = p_match_id
     AND mp.left_at IS NULL
     AND mp.is_organizer;
  v_has_host := v_host_rows > 0;

  -- Kapasitas mengikuti matches.max_players (mendukung Mexicano dan slot rotasi tambahan).
  IF v_match.max_players IS NOT NULL AND v_match.max_players >= 1 THEN
    v_max := v_match.max_players;
  ELSE
    v_open_slots := NULLIF(v_match.metadata ->> 'open_slots', '')::INTEGER;
    IF v_open_slots IS NOT NULL AND v_open_slots >= 1 THEN
      v_max := LEAST(v_logical, v_host_rows + v_open_slots);
    ELSE
      v_max := v_logical;
    END IF;
  END IF;
  v_max := GREATEST(v_max, 1);
  v_max_rows := v_max + 5;
  v_per_team := GREATEST(1, CEIL(v_max::NUMERIC / 2)::INTEGER);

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

  -- Hitung hanya pemain yang sudah terkonfirmasi (selaras dengan availableSlots di UI).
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
      OR COALESCE(mp.metadata ->> 'status', 'confirmed') = 'confirmed'
    );

  IF v_total >= v_max THEN
    RETURN jsonb_build_object('success', false, 'reason', 'full',
      'message', 'Slot pertandingan sudah penuh.');
  END IF;

  IF v_match.status = 'full' THEN
    UPDATE public.matches SET status = 'open' WHERE id = p_match_id;
  END IF;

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

  IF v_kind = 'coaching' THEN
    v_target := 1;
  ELSIF v_max <= 2 THEN
    IF v_has_host THEN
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
        IF v_t1 >= 1 THEN
          RETURN jsonb_build_object('success', false, 'reason', 'full',
            'message', 'Slot tim 1 sudah terisi.');
        END IF;
        v_target := 1;
      ELSIF v_want_team = 2 THEN
        IF v_t2 >= 1 THEN
          RETURN jsonb_build_object('success', false, 'reason', 'full',
            'message', 'Slot tim 2 sudah terisi.');
        END IF;
        v_target := 2;
      ELSIF v_t1 < 1 THEN
        v_target := 1;
      ELSE
        v_target := 2;
      END IF;
    END IF;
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
    'out_of_rating_range', (v_rating < v_min_rating OR v_rating > v_max_rating),
    'message', 'Permohonan terkirim. Menunggu persetujuan host.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_match(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_match(UUID, INTEGER) TO authenticated, service_role;
