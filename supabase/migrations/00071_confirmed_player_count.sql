-- ============================================================================
-- MATCHPOIN — Migration 00071: hitung pemain terkonfirmasi, bukan semua baris
-- Jalankan di: Supabase Dashboard -> SQL Editor (setelah 00070).
-- Idempoten dan aman dijalankan ulang.
--
-- Gejala: pemain gagal mengajukan slot ("Gagal bergabung dengan pertandingan.")
-- pada pertandingan yang halaman detailnya masih menampilkan slot tersedia.
--
-- Penyebab: trigger update_match_player_count menaikkan matches.current_players
-- untuk SETIAP baris match_participants, termasuk permohonan `pending` dan
-- undangan `invited`. CHECK valid_player_count (current_players <= max_players)
-- lalu menolak baris berikutnya. Pada pertandingan tunggal (max_players = 2)
-- satu permohonan pending sudah menghabiskan seluruh kapasitas, sehingga
-- pemain kedua dan seterusnya selalu gagal meski belum ada lawan terkonfirmasi.
--
-- Perbaikan:
--   1. current_players dihitung dari pemain TERKONFIRMASI saja (penyelenggara
--      atau metadata.status = 'confirmed'). Permohonan pending/undangan tidak
--      lagi memakan kapasitas pertandingan; batas jumlah permohonan tetap
--      dijaga oleh join_match lewat v_max_rows.
--   2. join_match membaca jenis pertandingan dari metadata.category lebih dulu.
--      Data lama menyimpan ganda dengan match_kind = 'single', sehingga
--      kapasitasnya salah dihitung 2 pemain, bukan 4.
--   3. Seluruh baris matches disinkronkan ulang dengan hitungan baru.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Trigger penghitung pemain: hanya baris terkonfirmasi
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_match_player_count()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_match_id UUID;
BEGIN
  v_match_id := COALESCE(NEW.match_id, OLD.match_id);
  IF v_match_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  UPDATE public.matches m
     SET current_players = (
       SELECT count(*)
         FROM public.match_participants mp
        WHERE mp.match_id = v_match_id
          AND mp.left_at IS NULL
          AND (
            mp.is_organizer
            OR COALESCE(mp.metadata ->> 'status', 'confirmed') = 'confirmed'
          )
     )
   WHERE m.id = v_match_id;

  RETURN COALESCE(NEW, OLD);
END;
$function$;

-- ---------------------------------------------------------------------------
-- 2. join_match: jenis pertandingan dibaca dari kategori (data lama ganda
--    tersimpan dengan match_kind = 'single')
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

  -- Host yang hanya mengelola tetap boleh mengisi slot pemain.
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

  IF v_match.status = 'full' THEN
    RETURN jsonb_build_object('success', false, 'reason', 'full',
      'message', 'Slot pertandingan sudah penuh.');
  END IF;

  IF (v_match.match_date + v_match.start_time) < (now() AT TIME ZONE 'Asia/Makassar') THEN
    RETURN jsonb_build_object('success', false, 'reason', 'past',
      'message', 'Jadwal pertandingan ini sudah lewat.');
  END IF;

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

  -- Kapasitas logis: coaching 1 pemain, ganda 4 pemain, tunggal 2 pemain.
  -- Kategori diperiksa lebih dulu karena data lama menyimpan pertandingan ganda
  -- dengan match_kind = 'single'; tanpa ini ganda dianggap penuh di 2 pemain.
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

  -- Slot yang dibuka host membatasi jumlah pemain, kecuali bila lebih besar
  -- dari kapasitas logis pertandingan.
  v_open_slots := NULLIF(v_match.metadata ->> 'open_slots', '')::INTEGER;
  IF v_open_slots IS NOT NULL AND v_open_slots >= 1 THEN
    v_max := LEAST(v_logical, v_host_rows + v_open_slots);
  ELSE
    v_max := v_logical;
  END IF;
  v_max := GREATEST(v_max, 1);
  -- Permohonan yang belum dijawab tidak memakan kapasitas pemain, tetapi tetap
  -- dibatasi supaya host tidak menerima permohonan tanpa batas.
  v_max_rows := v_max + 2;
  v_per_team := GREATEST(1, v_max / 2);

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
    -- Sesi coaching hanya satu pemain; tidak ada tim lawan.
    v_target := 1;
  ELSIF v_max <= 2 THEN
    IF v_has_host THEN
      -- Host sudah menempati Tim 1: hanya tersisa satu slot lawan.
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
      -- Tanpa host bermain, kedua sisi diisi pemain.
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
    'message', 'Permohonan terkirim. Menunggu persetujuan host.'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.join_match(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.join_match(UUID, INTEGER) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Kapasitas tersimpan minimal sebesar kapasitas logis
--    Data lama menyimpan pertandingan ganda dengan max_players = 2, sehingga
--    dua pemain terkonfirmasi saja sudah menabrak CHECK valid_player_count.
-- ---------------------------------------------------------------------------
UPDATE public.matches m
   SET max_players = GREATEST(
     m.max_players,
     CASE
       WHEN m.match_kind = 'coaching' THEN 2
       WHEN COALESCE(m.metadata ->> 'category', '') LIKE '%doubles%' THEN 4
       WHEN m.match_kind = 'double' THEN 4
       ELSE 2
     END
   )
 WHERE m.max_players < CASE
       WHEN m.match_kind = 'coaching' THEN 2
       WHEN COALESCE(m.metadata ->> 'category', '') LIKE '%doubles%' THEN 4
       WHEN m.match_kind = 'double' THEN 4
       ELSE 2
     END;

-- ---------------------------------------------------------------------------
-- 4. Sinkronkan ulang seluruh hitungan pemain dengan definisi baru
-- ---------------------------------------------------------------------------
UPDATE public.matches m
   SET current_players = COALESCE((
     SELECT count(*)
       FROM public.match_participants mp
      WHERE mp.match_id = m.id
        AND mp.left_at IS NULL
        AND (
          mp.is_organizer
          OR COALESCE(mp.metadata ->> 'status', 'confirmed') = 'confirmed'
        )
   ), 0);

COMMIT;
