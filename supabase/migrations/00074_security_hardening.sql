-- ============================================================================
-- 00074: Security hardening (Phase B / audit 2026-12)
-- Menutup tiga lubang yang ditemukan saat audit produksi:
--   C-7  : pemain bisa self-insert ke match_participants dengan status
--          'confirmed' / is_organizer=true, melewati persetujuan host.
--   C-8  : pemain bisa self-grant badge "verified" via player_profiles.
--   S-1s : award_match_exp masih bisa dipanggil anon (default privileges).
--
-- Semua perubahan mempertahankan alur aplikasi yang sah:
--   - Join normal memakai RPC join_match (SECURITY DEFINER, bypass RLS).
--   - Host membuat match memakai policy "organizers can invite participants".
--   - is_verified_player tidak pernah ditulis oleh client user di aplikasi.
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. C-7: batasi self-insert match_participants.
--    Pemain hanya boleh memasukkan dirinya sendiri sebagai permintaan
--    (status pending, bukan organizer). Host tetap bisa menambah peserta lain
--    lewat policy organizer (OR dengan policy di bawah, jadi tidak terdampak).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "users can join as themselves" ON public.match_participants;

CREATE POLICY "users can request to join as themselves"
  ON public.match_participants
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND is_organizer = false
    AND COALESCE(metadata ->> 'status', 'pending') = 'pending'
  );

-- ---------------------------------------------------------------------------
-- 2. C-8: guard kolom is_verified_player.
--    Mengikuti pola guard_role_column: hanya role sistem (postgres /
--    supabase_admin / service_role) yang boleh mengubahnya. Aplikasi tidak
--    pernah menulis kolom ini dari client user, jadi tidak ada jalur yang putus.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_verified_player()
  RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.is_verified_player IS DISTINCT FROM OLD.is_verified_player THEN
    IF current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
      RAISE EXCEPTION 'Status verified hanya dapat diubah oleh admin sistem.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_verified_player ON public.player_profiles;
CREATE TRIGGER trg_guard_verified_player
  BEFORE UPDATE ON public.player_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_verified_player();

-- ---------------------------------------------------------------------------
-- 3. S-1s: cabut akses anon dari award_match_exp.
--    Fungsi ini dipicu oleh trigger hasil pertandingan (bukan dipanggil client),
--    dan sudah grant ke authenticated + service_role di 00073. Anon tidak perlu.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.award_match_exp(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.award_match_exp(UUID) TO authenticated, service_role;

COMMIT;
