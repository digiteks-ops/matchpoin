-- ============================================================================
-- 00094 — Hapus pertandingan (Super Admin semua match, host match miliknya)
-- ============================================================================
-- Dipakai oleh:
--   * DELETE /api/admin/matches/[id] — Super Admin, match apa pun (mis. dicurigai
--     dimanipulasi). UI: /admin/settings?tab=matches → tombol Hapus.
--   * DELETE /api/host/matches/[id]  — host, hanya match yang ia buat dan belum
--     punya hasil. UI: /host/matches → daftar pertandingan buatan host.
--
-- Kebijakan:
--   * service_role (route sudah dijaga requireApiRole) atau pemanggil langsung
--     dengan auth.uid() yang berhak.
--   * Super Admin boleh menghapus match apa pun, termasuk yang sudah confirmed.
--   * Selain Super Admin hanya organizer match itu sendiri, dan hanya bila match
--     belum punya hasil (match_results kosong) serta bukan match turnamen.
--   * RULES.md: pembatalan normal memakai status `cancelled` + kolom `removed_*`.
--     Hard delete di sini adalah jalur pembersihan khusus (data keliru/dicurigai)
--     yang membuat baris benar-benar hilang dari riwayat dan klasemen.
--
-- Urutan FK-safe (diverifikasi terhadap DB live, 2026-12-12):
--   rating_history  — TIDAK punya FK ke matches; dihapus eksplisit.
--   player_exp      — akumulator total_exp; dikurangi dari ledger match_exp_awards
--                     sebelum ledger ikut CASCADE.
--   conversations   — match_id ON DELETE SET NULL, created_by RESTRICT; baris
--                     diskusi match dihapus lebih dulu agar tidak jadi percakapan
--                     kosong yatim.
--   notifications   — reference_id tanpa FK; notifikasi match dihapus agar tidak
--                     menautkan match yang sudah tiada.
--   matches         — match_participants, match_results, disputes,
--                     match_invitations, match_exp_awards, match_reviews,
--                     match_wo_reports, match_cancellation_requests CASCADE;
--                     user_reports & league_pairings SET NULL; conversations SET NULL.
--   audit_logs      — dicatat tanpa FK ke matches (data ringkas tetap tersimpan).
--
-- Rating pemain terdampak direkalkulasi oleh route setelah RPC selesai
-- (recalculatePlayersFromHistory) karena rating_history match yang dihapus hilang.
-- ============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.admin_delete_match(
  p_match_id UUID,
  p_actor UUID DEFAULT NULL,
  p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor UUID := COALESCE(p_actor, auth.uid());
  v_is_service BOOLEAN := auth.role() = 'service_role';
  v_match RECORD;
  v_is_super BOOLEAN := FALSE;
  v_has_result BOOLEAN := FALSE;
  v_player RECORD;
  v_exp_reversal BIGINT;
  v_counts JSONB := '{}'::JSONB;
  v_n INTEGER;
  v_snapshot JSONB;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Aktor tidak diketahui.';
  END IF;

  SELECT id, title, organizer_id, status, tournament_id, match_date, start_time
    INTO v_match
    FROM public.matches
   WHERE id = p_match_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pertandingan tidak ditemukan.';
  END IF;

  IF v_is_service THEN
    -- Route sudah memeriksa role; aktor tetap divalidasi ada di public.users.
    IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = v_actor) THEN
      RAISE EXCEPTION 'Aktor tidak valid.';
    END IF;
    SELECT public.has_role(v_actor, 'super_admin') INTO v_is_super;
  ELSE
    IF auth.uid() IS NULL OR v_actor <> auth.uid() THEN
      RAISE EXCEPTION 'Aktor tidak valid.';
    END IF;
    SELECT public.has_role(v_actor, 'super_admin') INTO v_is_super;
    IF NOT v_is_super AND v_match.organizer_id <> v_actor THEN
      RAISE EXCEPTION 'Hanya Super Admin atau pembuat pertandingan yang dapat menghapus pertandingan.';
    END IF;
  END IF;

  IF NOT COALESCE(v_is_super, FALSE) THEN
    IF v_match.tournament_id IS NOT NULL THEN
      RAISE EXCEPTION 'Pertandingan turnamen hanya dapat dihapus Super Admin.';
    END IF;
    SELECT EXISTS (SELECT 1 FROM public.match_results WHERE match_id = p_match_id)
      INTO v_has_result;
    IF v_has_result THEN
      RAISE EXCEPTION 'Pertandingan yang sudah punya hasil tidak dapat dihapus. Gunakan pembatalan lewat admin.';
    END IF;
  END IF;

  -- Snapshot ringkas untuk audit (baris match akan hilang).
  v_snapshot := jsonb_build_object(
    'title', v_match.title,
    'organizer_id', v_match.organizer_id,
    'status', v_match.status,
    'tournament_id', v_match.tournament_id,
    'match_date', v_match.match_date,
    'start_time', v_match.start_time
  );

  -- 1. rating_history tidak punya FK ke matches.
  DELETE FROM public.rating_history WHERE match_id = p_match_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('rating_history', v_n);

  -- 2. Kembalikan EXP yang sudah diberikan match ini ke pemain.
  FOR v_player IN
    SELECT user_id, SUM(exp_amount)::BIGINT AS exp_total
      FROM public.match_exp_awards
     WHERE match_id = p_match_id
     GROUP BY user_id
  LOOP
    v_exp_reversal := COALESCE(v_player.exp_total, 0);
    IF v_exp_reversal > 0 THEN
      UPDATE public.player_exp
         SET total_exp = GREATEST(0, total_exp - v_exp_reversal),
             updated_at = now()
       WHERE user_id = v_player.user_id;
    END IF;
  END LOOP;
  SELECT COUNT(*)::INTEGER INTO v_n
    FROM public.match_exp_awards WHERE match_id = p_match_id;
  v_counts := v_counts || jsonb_build_object('exp_awards_reversed', v_n);

  -- 3. Percakapan match (messages + conversation_members ikut CASCADE).
  DELETE FROM public.conversations WHERE match_id = p_match_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('conversations', v_n);

  -- 4. Notifikasi yang menautkan match ini (reference_id tanpa FK).
  DELETE FROM public.notifications WHERE reference_id = p_match_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('notifications', v_n);

  -- 5. Baris match; turunan lain CASCADE / SET NULL.
  DELETE FROM public.matches WHERE id = p_match_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'Pertandingan gagal dihapus.';
  END IF;
  v_counts := v_counts || jsonb_build_object('matches', v_n);

  -- 6. Audit trail (tanpa FK ke matches).
  INSERT INTO public.audit_logs (admin_id, actor_id, action, entity_type, entity_id, reason, metadata)
  VALUES (
    v_actor,
    v_actor,
    'match.delete',
    'match',
    p_match_id,
    COALESCE(NULLIF(btrim(COALESCE(p_reason, '')), ''), 'Penghapusan pertandingan'),
    v_counts || jsonb_build_object(
      'by_super_admin', COALESCE(v_is_super, FALSE),
      'match', v_snapshot
    )
  );

  RETURN v_counts || jsonb_build_object('snapshot', v_snapshot);
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_match(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_match(UUID, UUID, TEXT) TO service_role;

COMMENT ON FUNCTION public.admin_delete_match(UUID, UUID, TEXT) IS
  'Hard delete pertandingan (FK-safe, satu transaksi). Super Admin: semua match. Host: hanya match miliknya tanpa hasil. UI: /admin/settings?tab=matches dan /host/matches.';

INSERT INTO public.schema_migrations (id, name, content_hash, applied_at, source)
VALUES ('00094_admin_delete_match.sql', '00094_admin_delete_match.sql', NULL, now(), 'applied-2026-12-12')
ON CONFLICT (id) DO NOTHING;

COMMIT;