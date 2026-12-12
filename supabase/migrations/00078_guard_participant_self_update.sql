-- ============================================================================
-- 00078: guard_participant_self_update — scope UPDATE peserta (C-7 / P0-2).
--
-- Audit 2026-12 (C-7): kebijakan RLS UPDATE `match_participants` tidak punya
-- cakupan kolom, sehingga pemain login bisa PATCH barisnya sendiri:
--   1. Self-confirm: set metadata.status='confirmed' tanpa persetujuan host —
--    lalu tampil sebagai pemain terkonfirmasi, ikut menghasilkan skor, dan
--    mendapat rating + EXP.
--   2. Re-entry: setelah dihapus host (status cancelled/rejected + left_at),
--    pemain bisa mem-PATCH dirinya kembali sebagai confirmed.
--   3. Self-escalate: set is_organizer=true pada barisnya sendiri.
--
-- Kebijakan INSERT sudah di-scope (00074: self-insert hanya pending + bukan
-- organizer). Migrasi ini menutup sisi UPDATE dengan trigger BEFORE UPDATE
-- yang membatasi transisi yang sah untuk pemegang baris (bukan organizer):
--   - identitas (user_id) dan peran (is_organizer) tidak boleh diubah sendiri;
--   - transisi status yang diizinkan:
--       invited -> confirmed | declined | expired   (tanggapan undangan,
--                                                    invite-service.ts)
--       pending -> cancelled                        (batalkan permohonan
--                                                    sendiri, cancelMatchRequest)
--       status non-aktif -> pending                 (ajukan ulang lewat
--                                                    join_match setelah
--                                                    dihapus/menolak/kedaluwarsa)
--   - tanpa perubahan status: diizinkan (identity/role tetap dicek di atas);
--   - sisanya ditolak dengan ERRCODE 42501 (insufficient_privilege).
--
-- Jalur lain tidak terpengaruh:
--   - service_role / background: auth.uid() NULL — trigger langsung lolos;
--   - organizer (pemegang baris organizer atau penyelenggara pertandingan):
--     lolos; RLS policy tetap membatasi baris mana yang boleh mereka sentuh;
--   - baris milik pemain lain (operasi organizer atas peserta): OLD.user_id
--     <> pemanggil — trigger lolos; validasi aplikasi (assertOrganizer) dan
--     trigger kapasitas (00077) tetap mengawasi.
--
-- leave_match memakai DELETE (bukan UPDATE), jadi alur keluar pertandingan
-- tidak terpengaruh.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_participant_self_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_caller UUID := auth.uid();
  v_old_status TEXT;
  v_new_status TEXT;
BEGIN
  -- service_role / tugas latar belakang: tanpa klaim JWT.
  IF v_caller IS NULL THEN
    RETURN NEW;
  END IF;

  -- Baris milik pemain lain: policy RLS hanya membuka organizer; validasi
  -- aplikasi (assertOrganizer) dan guard kapasitas sudah mengawasi jalur ini.
  IF OLD.user_id <> v_caller THEN
    RETURN NEW;
  END IF;

  -- Baris organizer sendiri: selalu boleh.
  IF OLD.is_organizer THEN
    RETURN NEW;
  END IF;

  -- Pemanggil adalah organizer aktif pertandingan ini: jalur organizer.
  IF EXISTS (
    SELECT 1
      FROM public.match_participants mp
     WHERE mp.match_id = OLD.match_id
       AND mp.is_organizer
       AND mp.left_at IS NULL
       AND mp.user_id = v_caller
  ) THEN
    RETURN NEW;
  END IF;

  -- Identitas dan peran tidak pernah boleh diubah sendiri.
  IF NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.is_organizer IS DISTINCT FROM OLD.is_organizer THEN
    RAISE EXCEPTION 'Peran dan identitas peserta tidak dapat diubah sendiri.'
      USING ERRCODE = '42501';
  END IF;

  v_old_status := COALESCE(OLD.metadata ->> 'status', 'confirmed');
  v_new_status := COALESCE(NEW.metadata ->> 'status', 'confirmed');

  -- Tanpa perubahan status: aman (cek identitas/role di atas sudah cukup).
  IF v_old_status = v_new_status THEN
    RETURN NEW;
  END IF;

  -- Tanggapan undangan: invited -> confirmed/declined/expired.
  IF v_old_status = 'invited'
     AND v_new_status IN ('confirmed', 'declined', 'expired') THEN
    RETURN NEW;
  END IF;

  -- Membatalkan permohonan sendiri: pending -> cancelled.
  IF v_old_status = 'pending' AND v_new_status = 'cancelled' THEN
    RETURN NEW;
  END IF;

  -- Mengajukan ulang permohonan (join_match) dari status non-aktif.
  IF v_new_status = 'pending'
     AND v_old_status NOT IN ('confirmed', 'invited', 'pending') THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Perubahan status peserta tidak diizinkan.'
    USING ERRCODE = '42501';
END;
$$;

REVOKE ALL ON FUNCTION public.guard_participant_self_update() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_participant_self_update() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_guard_participant_self_update ON public.match_participants;
CREATE TRIGGER trg_guard_participant_self_update
  BEFORE UPDATE ON public.match_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_participant_self_update();
