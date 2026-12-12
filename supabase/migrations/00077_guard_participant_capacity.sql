-- ============================================================================
-- 00077: guard_participant_capacity — backstop kapasitas peserta (C-5 / P1-3).
--
-- Audit 2026-12 (C-5): acceptParticipantRequest() membaca jumlah peserta
-- terkonfirmasi, memutuskan masih ada slot, lalu meng-update baris peserta —
-- tanpa lock baris match dan tanpa transaksi. Dua konfirmasi yang dilakukan
-- bersamaan bisa lolos keduanya dan melewati kapasitas (oversubscription).
--
-- Backstop parsial sudah ada: CHECK `valid_player_count`
-- (current_players <= max_players) pada matches. Namun CHECK baru terlambat:
-- trigger AFTER update_match_player_count() menghitung ulang current_players
-- setelah baris peserta committed, sehingga error yang muncul adalah
-- constraint violation mentah, bukan pesan yang ramah — dan permintaan
-- pending tidak pernah dihitung sama sekali.
--
-- Solusi: trigger BEFORE INSERT OR UPDATE pada match_participants yang
--   1. mengunci baris match (SELECT ... FOR UPDATE) sehingga konfirmasi
--     bersamaan diserialisasi oleh database;
--   2. menghitung peserta aktif terkonfirmasi dengan logika yang sama persis
--      dengan trigger AFTER update_match_player_count() (left_at IS NULL AND
--      (is_organizer OR metadata->>'status' = 'confirmed'));
--   3. menolak konfirmasi yang melewati kapasitas dengan pesan ramah
--      'Slot pertandingan sudah penuh.' (ERRCODE 23514, sama seperti CHECK).
--
-- Aturan skip (agar tidak pernah menolak jalur sah):
--   - baris organizer (jalur pembuatan match / roster tervalidasi di app);
--   - transisi yang tidak menjadikan baris terkonfirmasi (pending, rejected,
--     expired, dsb.);
--   - baris non-aktif (left_at IS NOT NULL) — tidak dihitung oleh trigger
--     AFTER, jadi tidak mungkin melewatkan kapasitas;
--   - UPDATE di mana baris SUDAH terkonfirmasi dan aktif sebelumnya
--     (tidak ada perubahan hitungan, mis. perubahan metadata lain);
--   - match tidak ditemukan atau max_players NULL (defensif; data produksi
--     saat ini tidak punya NULL).
--
-- Urutan lock seragam dengan join_match (match dulu, lalu peserta) sehingga
-- tidak mungkin deadlock. Trigger ini SECURITY DEFINER dengan search_path
-- terkunci, konsisten dengan trigger lain di tabel ini.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.guard_participant_capacity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_max_players INTEGER;
  v_confirmed INTEGER;
BEGIN
  -- Hanya baris yang akan dihitung sebagai peserta aktif terkonfirmasi.
  IF NEW.left_at IS NOT NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.is_organizer THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.metadata ->> 'status', 'confirmed') <> 'confirmed' THEN
    RETURN NEW;
  END IF;

  -- UPDATE pada baris yang sudah terkonfirmasi & aktif: hitungan tidak berubah.
  IF TG_OP = 'UPDATE'
     AND OLD.left_at IS NULL
     AND NOT OLD.is_organizer
     AND COALESCE(OLD.metadata ->> 'status', 'confirmed') = 'confirmed' THEN
    RETURN NEW;
  END IF;

  -- Kunci baris match: konfirmasi bersamaan diserialisasi di sini.
  SELECT max_players
    INTO v_max_players
    FROM public.matches
   WHERE id = NEW.match_id
     FOR UPDATE;

  IF NOT FOUND OR v_max_players IS NULL THEN
    RETURN NEW;
  END IF;

  -- Hitungan cermin trigger AFTER update_match_player_count().
  SELECT count(*)
    INTO v_confirmed
    FROM public.match_participants mp
   WHERE mp.match_id = NEW.match_id
     AND mp.left_at IS NULL
     AND (
       mp.is_organizer
       OR COALESCE(mp.metadata ->> 'status', 'confirmed') = 'confirmed'
     );

  IF v_confirmed >= v_max_players THEN
    RAISE EXCEPTION 'Slot pertandingan sudah penuh.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_participant_capacity() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guard_participant_capacity() TO authenticated, service_role;

DROP TRIGGER IF EXISTS trg_guard_participant_capacity ON public.match_participants;
CREATE TRIGGER trg_guard_participant_capacity
  BEFORE INSERT OR UPDATE ON public.match_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_participant_capacity();
