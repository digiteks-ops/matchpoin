-- ============================================================================
-- 00089 — Fix audit insert in admin_delete_user (admin_id FK ke admin_users)
-- ============================================================================
-- 00087 gagal saat mencatat audit: audit_logs.admin_id mereferensikan tabel
-- legacy public.admin_users (kosong), bukan public.users. Transaksi ter-rollback
-- dengan aman (terbukti saat uji E2E). Perbaikan: admin_id = NULL; aktor tetap
-- tercatat di actor_id (FK ke public.users).
-- ============================================================================

-- ============================================================================
-- 00087 — Super Admin: hapus pengguna (hard delete, FK-safe, satu transaksi)
-- ============================================================================
-- Dipakai oleh DELETE /api/admin/users/[id] (UI: Manajemen User › Hapus).
--
-- Kebijakan:
--   * Hanya service_role (route sudah dijaga requireApiRole("super_admin")) atau
--     Super Admin langsung (auth.uid()) yang boleh menjalankan.
--   * Tidak boleh menghapus akun sendiri.
--   * Tidak boleh menghapus akun Super Admin lain (cabut role dulu).
--   * Tidak boleh menghapus user yang masih mengelola turnamen atau memiliki/
--     mengelola komunitas — pindahkan kepemilikan terlebih dahulu.
--
-- Urutan FK-safe (mengikuti pola hard-delete Phase 3):
--   1. Percakapan buatan target (conversations.created_by RESTRICT, NOT NULL).
--   2. Match yang diorganisasi target + seluruh turunannya. rating_history tidak
--      punya FK ke matches — barisnya dihapus eksplisit.
--   3. Hasil match di match lain yang dikirim target: atribusi dialihkan ke
--      organizer match tersebut (match_results.submitted_by RESTRICT, NOT NULL).
--   4. Kolom RESTRICT/NO ACTION lain dibersihkan (SET NULL / dialihkan ke aktor).
--   5. public.users (cascade besar) lalu auth.users.
--   6. Audit trail dicatat (tanpa FK ke target).
--
-- Rating pemain lain direkalkulasi oleh route setelah RPC ini selesai
-- (mpr_recalculate_all_players) karena rating_history match yang dihapus ikut
-- hilang.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.admin_delete_user(
  p_user_id UUID,
  p_actor UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_actor UUID := COALESCE(p_actor, auth.uid());
  v_is_service BOOLEAN := auth.role() = 'service_role';
  v_match_ids UUID[];
  v_counts JSONB := '{}'::JSONB;
  v_n INTEGER;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Aktor tidak diketahui.';
  END IF;

  IF NOT v_is_service THEN
    IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'super_admin') THEN
      RAISE EXCEPTION 'Hanya Super Admin yang dapat menghapus pengguna.';
    END IF;
    IF v_actor <> auth.uid() THEN
      RAISE EXCEPTION 'Aktor tidak valid.';
    END IF;
  END IF;

  IF p_user_id = v_actor THEN
    RAISE EXCEPTION 'Tidak dapat menghapus akun sendiri.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id) THEN
    RAISE EXCEPTION 'Pengguna tidak ditemukan.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_roles ur
    JOIN public.roles r ON r.id = ur.role_id
    WHERE ur.user_id = p_user_id AND ur.revoked_at IS NULL AND r.code = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Akun Super Admin tidak dapat dihapus. Cabut role terlebih dahulu.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.tournaments WHERE organizer_id = p_user_id) THEN
    RAISE EXCEPTION 'Pengguna masih mengelola turnamen. Pindahkan atau hapus turnamen terlebih dahulu.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.communities
    WHERE owner_id = p_user_id OR admin_id = p_user_id
  ) THEN
    RAISE EXCEPTION 'Pengguna masih memiliki komunitas. Pindahkan kepemilikan terlebih dahulu.';
  END IF;

  -- 1. Percakapan yang dibuat target (FK RESTRICT, NOT NULL).
  DELETE FROM public.conversations WHERE created_by = p_user_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('conversations', v_n);

  -- 2. Match yang diorganisasi target.
  SELECT array_agg(id) INTO v_match_ids
    FROM public.matches WHERE organizer_id = p_user_id;

  IF v_match_ids IS NOT NULL THEN
    DELETE FROM public.rating_history WHERE match_id = ANY(v_match_ids);
    DELETE FROM public.conversations WHERE match_id = ANY(v_match_ids);
    DELETE FROM public.league_pairings WHERE match_id = ANY(v_match_ids);
    DELETE FROM public.user_reports WHERE match_id = ANY(v_match_ids);
    DELETE FROM public.matches WHERE id = ANY(v_match_ids);
    v_counts := v_counts || jsonb_build_object('matches', cardinality(v_match_ids));
  END IF;

  -- 3. Hasil match di match lain: atribusi pindah ke organizer match.
  UPDATE public.match_results r
     SET submitted_by = m.organizer_id
    FROM public.matches m
   WHERE r.match_id = m.id
     AND r.submitted_by = p_user_id
     AND m.organizer_id <> p_user_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_counts := v_counts || jsonb_build_object('results_reassigned', v_n);

  UPDATE public.match_results SET resolved_by = NULL WHERE resolved_by = p_user_id;

  -- 4. Referensi RESTRICT/NO ACTION lain.
  UPDATE public.tournament_registration_audit_logs SET actor_id = v_actor WHERE actor_id = p_user_id;
  UPDATE public.audit_logs SET user_id = NULL WHERE user_id = p_user_id;
  UPDATE public.audit_logs SET actor_id = NULL WHERE actor_id = p_user_id;
  UPDATE public.audit_logs SET admin_id = NULL WHERE admin_id = p_user_id;
  UPDATE public.role_audit_logs SET user_id = NULL WHERE user_id = p_user_id;
  UPDATE public.role_audit_logs SET actor_id = NULL WHERE actor_id = p_user_id;
  UPDATE public.user_roles SET assigned_by = NULL WHERE assigned_by = p_user_id;
  UPDATE public.user_roles SET revoked_by = NULL WHERE revoked_by = p_user_id;
  UPDATE public.users SET banned_by = NULL WHERE banned_by = p_user_id;
  UPDATE public.tennis_courts SET created_by = NULL WHERE created_by = p_user_id;
  UPDATE public.tennis_courts SET verified_by = NULL WHERE verified_by = p_user_id;
  UPDATE public.player_profiles SET verified_by = NULL WHERE verified_by = p_user_id;
  UPDATE public.rating_history SET opponent_id = NULL WHERE opponent_id = p_user_id;
  UPDATE public.rating_history SET reversed_by = NULL WHERE reversed_by = p_user_id;
  UPDATE public.matches SET ranked_by = NULL WHERE ranked_by = p_user_id;
  UPDATE public.matches SET submitted_by = NULL WHERE submitted_by = p_user_id;
  UPDATE public.matches SET cancelled_by = NULL WHERE cancelled_by = p_user_id;
  UPDATE public.community_members SET decided_by = NULL WHERE decided_by = p_user_id;
  UPDATE public.community_members SET invited_by = NULL WHERE invited_by = p_user_id;
  UPDATE public.community_hosts SET granted_by = NULL WHERE granted_by = p_user_id;
  UPDATE public.community_host_requests SET decided_by = NULL WHERE decided_by = p_user_id;
  UPDATE public.host_applications SET reviewed_by = NULL WHERE reviewed_by = p_user_id;
  UPDATE public.whatsapp_outbox SET created_by = NULL WHERE created_by = p_user_id;
  UPDATE public.file_metadata SET verified_by = NULL WHERE verified_by = p_user_id;
  UPDATE public.tournament_participants SET approved_by = NULL WHERE approved_by = p_user_id;
  UPDATE public.match_status_audit_logs SET actor_id = NULL WHERE actor_id = p_user_id;
  UPDATE public.disputes SET resolved_by = NULL WHERE resolved_by = p_user_id;

  -- Tabel dengan kolom user_id tanpa FK ke users.
  DELETE FROM public.analytics_events WHERE user_id = p_user_id;
  DELETE FROM public.feedback WHERE user_id = p_user_id;
  DELETE FROM public.league_participants WHERE user_id = p_user_id;

  -- 5. Baris akun (cascade besar) lalu auth.
  DELETE FROM public.users WHERE id = p_user_id;
  DELETE FROM auth.users WHERE id = p_user_id;
  v_counts := v_counts || jsonb_build_object('auth_users', 1);

  -- 6. Audit trail.
  INSERT INTO public.audit_logs (admin_id, actor_id, action, entity_type, entity_id, reason, metadata)
  VALUES (
    NULL, -- admin_users legacy (FK); actor user tetap tercatat di actor_id
    v_actor,
    'user.delete',
    'user',
    p_user_id,
    'Penghapusan akun oleh Super Admin',
    v_counts
  );

  RETURN v_counts;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_delete_user(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_delete_user(UUID, UUID) TO service_role;

COMMENT ON FUNCTION public.admin_delete_user(UUID, UUID) IS
  'Hard delete pengguna (FK-safe, satu transaksi) untuk Super Admin. UI: /admin/settings?tab=users.';