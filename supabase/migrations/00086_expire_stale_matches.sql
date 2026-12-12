-- ============================================================================
-- 00086 — Stale match expiry (follow-up audit 2026-12)
-- ============================================================================
-- Masalah: tidak ada job yang menutup pertandingan yang tidak pernah mencapai
-- status terminal setelah tanggal mainnya. Baris seperti ini menumpuk di daftar
-- host/pemain selamanya (temuan audit: match lama tetap `open`/`pending`).
--
-- Catatan status: `completed` sudah dilebur menjadi `confirmed` (00048b).
-- Pertandingan `confirmed` adalah riwayat final dan TIDAK disentuh job ini.
-- Yang ditutup: open/full/in_progress/pending yang sudah lewat masa tenggang.
--
-- Aturan:
--   * Masa tenggang 7 hari (dapat diatur lewat p_grace_days) dihitung dari
--     tanggal + jam mulai di zona waktu platform (Asia/Makassar).
--   * Tidak menyentuh match yang masih punya hasil `pending`/`confirmed`
--     (menunggu konfirmasi / sudah selesai) atau sengketa terbuka.
--   * Idempoten: hanya baris yang masih non-terminal yang diubah.
--
-- Pemakaian: cron harian /api/cron/expire-stale-matches (service_role).
-- Catatan tracking: setelah diterapkan, file ini dicatat di
-- public.schema_migrations (scripts/supabase/migration-drift.mjs --backfill).
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_matches_stale_expiry
  ON public.matches (match_date)
  WHERE status IN ('open', 'full', 'in_progress', 'pending');

CREATE OR REPLACE FUNCTION public.expire_stale_matches(
  p_limit INTEGER DEFAULT 200,
  p_grace_days INTEGER DEFAULT 7
)
RETURNS SETOF UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_now TIMESTAMPTZ := now();
  v_cutoff TIMESTAMPTZ;
  v_row RECORD;
BEGIN
  IF auth.role() <> 'service_role' AND NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Hanya sistem atau Admin yang dapat menutup pertandingan basi.';
  END IF;

  v_cutoff := v_now - make_interval(days => GREATEST(1, LEAST(COALESCE(p_grace_days, 7), 365)));

  FOR v_row IN
    SELECT m.id
      FROM public.matches m
     WHERE m.status IN ('open', 'full', 'in_progress', 'pending')
       AND ((m.match_date + m.start_time) AT TIME ZONE 'Asia/Makassar') < v_cutoff
       AND NOT EXISTS (
         SELECT 1 FROM public.match_results r
          WHERE r.match_id = m.id AND r.status IN ('pending', 'confirmed')
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.disputes d
          WHERE d.match_id = m.id AND d.status = 'open'
       )
     ORDER BY m.match_date ASC, m.start_time ASC
     LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 200), 500))
     FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.matches
       SET status = 'expired',
           metadata = COALESCE(metadata, '{}'::JSONB)
             || jsonb_build_object('status_reason', 'stale_expired', 'expired_at', v_now)
     WHERE id = v_row.id
       AND status IN ('open', 'full', 'in_progress', 'pending');

    IF FOUND THEN
      RETURN NEXT v_row.id;
    END IF;
  END LOOP;
END;
$function$;

REVOKE ALL ON FUNCTION public.expire_stale_matches(INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_stale_matches(INTEGER, INTEGER) TO service_role;

COMMENT ON FUNCTION public.expire_stale_matches(INTEGER, INTEGER) IS
  'Menutup pertandingan non-terminal yang lewat > p_grace_days dari jadwal (cron harian). Audit 2026-12 follow-up.';