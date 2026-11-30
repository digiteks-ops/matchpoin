-- ============================================================================
-- MATCHPOIN — Migration 00066: Phase 2 pembuatan pertandingan oleh host
-- Jalankan di: Supabase Dashboard -> SQL Editor (setelah 00065).
-- Idempoten dan aman untuk data yang sudah ada.
--
-- Menambah:
--   * match_series        : aturan pengulangan (hari tertentu / mingguan).
--   * matches.match_kind  : single | double | coaching
--   * matches.gender      : male | female | mixed | any (batas gender peserta)
--   * matches.host_role   : host_and_play | host_only
--   * matches.match_finder: pertandingan "Carikan Lawan" (undangan otomatis)
--   * matches.series_id   : rangkaian pertandingan berulang
-- ============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Rangkaian pertandingan berulang
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.match_series (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organizer_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  community_id UUID REFERENCES public.communities(id) ON DELETE SET NULL,
  starts_on DATE NOT NULL,
  days_of_week SMALLINT[] NOT NULL DEFAULT '{}',
  weekly BOOLEAN NOT NULL DEFAULT FALSE,
  occurrences SMALLINT NOT NULL DEFAULT 1
    CHECK (occurrences >= 1 AND occurrences <= 52),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (weekly OR cardinality(days_of_week) > 0)
);

CREATE INDEX IF NOT EXISTS idx_match_series_organizer
  ON public.match_series (organizer_id, created_at DESC);

ALTER TABLE public.match_series ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS match_series_read ON public.match_series;
CREATE POLICY match_series_read ON public.match_series
  FOR SELECT TO authenticated
  USING (
    organizer_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
  );

DROP POLICY IF EXISTS match_series_insert ON public.match_series;
CREATE POLICY match_series_insert ON public.match_series
  FOR INSERT TO authenticated
  WITH CHECK (
    organizer_id = (select auth.uid())
    AND public.has_role((select auth.uid()), 'host')
  );

DROP POLICY IF EXISTS match_series_delete ON public.match_series;
CREATE POLICY match_series_delete ON public.match_series
  FOR DELETE TO authenticated
  USING (
    organizer_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
  );

-- ---------------------------------------------------------------------------
-- 2. Kolom baru pada matches
-- ---------------------------------------------------------------------------

ALTER TABLE public.matches
  ADD COLUMN IF NOT EXISTS match_kind TEXT NOT NULL DEFAULT 'single',
  ADD COLUMN IF NOT EXISTS gender TEXT NOT NULL DEFAULT 'any',
  ADD COLUMN IF NOT EXISTS host_role TEXT NOT NULL DEFAULT 'host_and_play',
  ADD COLUMN IF NOT EXISTS match_finder BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES public.match_series(id) ON DELETE SET NULL;

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS chk_matches_match_kind;
ALTER TABLE public.matches
  ADD CONSTRAINT chk_matches_match_kind
  CHECK (match_kind IN ('single', 'double', 'coaching'));

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS chk_matches_gender;
ALTER TABLE public.matches
  ADD CONSTRAINT chk_matches_gender
  CHECK (gender IN ('male', 'female', 'mixed', 'any'));

ALTER TABLE public.matches DROP CONSTRAINT IF EXISTS chk_matches_host_role;
ALTER TABLE public.matches
  ADD CONSTRAINT chk_matches_host_role
  CHECK (host_role IN ('host_and_play', 'host_only'));

CREATE INDEX IF NOT EXISTS idx_matches_series
  ON public.matches (series_id) WHERE series_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 3. Helper: apakah pemain memenuhi batas gender pertandingan?
--    Dipakai aplikasi saat pemain mengajukan diri (join_match) dan saat host
--    menerima permohonan. Tidak dipasang sebagai trigger agar data lama tetap
--    utuh dan turnamen tetap memakai aturan kategorinya sendiri.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.player_matches_gender(
  p_user_id UUID,
  p_gender TEXT
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE COALESCE(p_gender, 'any')
    WHEN 'any' THEN TRUE
    WHEN 'mixed' THEN TRUE
    ELSE EXISTS (
      SELECT 1 FROM public.users u
      WHERE u.id = p_user_id AND u.gender::TEXT = p_gender
    )
  END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Penjaga gender pada peserta pertandingan
--    Hanya aktif untuk pertandingan dengan batas gender eksplisit; pertandingan
--    lama dan turnamen (gender = 'any') tidak terpengaruh. Penyelenggara selalu
--    diizinkan karena host tidak selalu ikut bermain.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.match_enforce_gender()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_gender TEXT;
BEGIN
  IF NEW.is_organizer IS TRUE THEN
    RETURN NEW;
  END IF;

  SELECT gender INTO v_gender FROM public.matches WHERE id = NEW.match_id;
  IF v_gender IS NULL OR v_gender IN ('any', 'mixed') THEN
    RETURN NEW;
  END IF;
  IF public.player_matches_gender(NEW.user_id, v_gender) THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Pemain tidak memenuhi batas gender pertandingan ini.';
END $$;

DROP TRIGGER IF EXISTS trg_match_participants_gender ON public.match_participants;
CREATE TRIGGER trg_match_participants_gender
  BEFORE INSERT ON public.match_participants
  FOR EACH ROW EXECUTE FUNCTION public.match_enforce_gender();

COMMIT;
