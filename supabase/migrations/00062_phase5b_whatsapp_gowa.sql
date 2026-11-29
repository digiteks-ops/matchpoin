-- ============================================================================
-- MATCHPOIN — Migration 00062: GOWA WhatsApp outbox + invitations by rating
-- Run in: Supabase Dashboard -> SQL Editor (after 00061).
-- Additive and safe for existing data (no row is deleted or rewritten).
--
-- CARA JALAN (penting):
--   1. Buka berkas ini, tekan Ctrl+A (pilih SEMUA teks), lalu Run sekali.
--   2. Jika editor menolak, jalankan per blok: BLOK 1, lalu BLOK 2, lalu BLOK 3.
--      Setiap blok sudah lengkap (punya BEGIN/COMMIT sendiri) dan aman diulang.
--
-- CATATAN: berkas ini sengaja TIDAK memakai dollar-quote tanpa nama. Blok
-- PL/pgSQL memakai tag bernama (claim / do_type / do_unique) supaya tidak
-- terpotong bila teks ditempel sebagian / editor memotong query panjang.
--
-- Isi:
--   1. users.wa_opt_out (pemain boleh berhenti menerima undangan WhatsApp).
--   2. whatsapp_outbox: antrean pesan agar pengiriman bisa dicicil dari UI
--      (status queued/sending/sent/failed) dan tidak memblokir request.
--   3. claim_whatsapp_outbox(): klaim baris secara atomik (FOR UPDATE SKIP
--      LOCKED) supaya dua pemanggil bersamaan tidak mengirim pesan yang sama.
--   4. match_invitations: undangan per pertandingan per pemain dengan unique
--      (match_id, invitee_id) untuk mencegah duplikat.
--   5. notification_type 'match_invitation' untuk inbox dalam aplikasi.
--
-- CATATAN KOMPATIBILITAS (penting):
--   Database live sudah memiliki tabel lama `match_invitations` dengan kolom
--   `invitee_id` dan status bertipe enum `public.invitation_status`
--   (pending/accepted/declined/expired), serta `expires_at NOT NULL`.
--   Migrasi ini MENYESUAIKAN diri ke bentuk itu (bukan membuat tabel kedua):
--     - menambah label enum 'queued'/'sent'/'failed',
--     - menambah kolom target_rating/queued_at/sent_at,
--     - memberi default `expires_at` agar insert lama tetap valid.
--   Tidak ada kolom yang dihapus atau diganti nama.
--
--   Catatan PostgreSQL: nilai enum yang baru ditambahkan lewat
--   ALTER TYPE ... ADD VALUE tidak boleh dipakai pada transaksi yang sama.
--   Karena itu migrasi ini dibagi menjadi beberapa transaksi: label enum
--   di-COMMIT lebih dulu, baru dipakai di blok berikutnya.
-- ============================================================================


-- ============================================================================
-- BLOK 1 — Opt-out, outbox WhatsApp, fungsi klaim
-- ============================================================================
BEGIN;

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS wa_opt_out BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.whatsapp_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  related_type TEXT,
  related_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ
);

ALTER TABLE public.whatsapp_outbox
  DROP CONSTRAINT IF EXISTS chk_whatsapp_outbox_status;
ALTER TABLE public.whatsapp_outbox
  ADD CONSTRAINT chk_whatsapp_outbox_status
  CHECK (status IN ('queued', 'sending', 'sent', 'failed'));

CREATE INDEX IF NOT EXISTS idx_whatsapp_outbox_status_created
  ON public.whatsapp_outbox (status, created_at);

CREATE INDEX IF NOT EXISTS idx_whatsapp_outbox_creator_created
  ON public.whatsapp_outbox (created_by, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_whatsapp_outbox_user_created
  ON public.whatsapp_outbox (user_id, created_at DESC);

-- Hanya service role yang boleh membaca/menulis outbox. Tanpa policy RLS,
-- anon/authenticated tidak bisa mengakses tabel ini.
ALTER TABLE public.whatsapp_outbox ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.claim_whatsapp_outbox(p_limit INTEGER DEFAULT 5)
RETURNS SETOF public.whatsapp_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $claim$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT id
      FROM public.whatsapp_outbox
     WHERE status = 'queued'
     ORDER BY created_at
     FOR UPDATE SKIP LOCKED
     LIMIT GREATEST(COALESCE(p_limit, 1), 1)
  )
  UPDATE public.whatsapp_outbox o
     SET status = 'sending',
         attempts = o.attempts + 1,
         claimed_at = now()
    FROM picked
   WHERE o.id = picked.id
  RETURNING o.*;
END;
$claim$;

REVOKE ALL ON FUNCTION public.claim_whatsapp_outbox(INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.claim_whatsapp_outbox(INTEGER) TO service_role;

COMMIT;


-- ============================================================================
-- BLOK 2 — Tipe notifikasi + enum invitation_status
-- (label enum di-COMMIT di akhir blok ini sebelum dipakai di BLOK 3)
-- ============================================================================
ALTER TYPE public.notification_type ADD VALUE IF NOT EXISTS 'match_invitation';

BEGIN;

-- Fresh install: buat tipe. Legacy: sudah ada, lewati.
DO $do_type$
BEGIN
  CREATE TYPE public.invitation_status AS ENUM (
    'pending', 'accepted', 'declined', 'expired', 'queued', 'sent', 'failed'
  );
EXCEPTION
  WHEN duplicate_object THEN NULL;
END;
$do_type$;

-- Legacy: tambah label baru (di-COMMIT di akhir blok ini).
ALTER TYPE public.invitation_status ADD VALUE IF NOT EXISTS 'queued';
ALTER TYPE public.invitation_status ADD VALUE IF NOT EXISTS 'sent';
ALTER TYPE public.invitation_status ADD VALUE IF NOT EXISTS 'failed';

COMMIT;


-- ============================================================================
-- BLOK 3 — Tabel undangan (label enum di atas sudah ter-COMMIT)
-- ============================================================================
BEGIN;

-- Fresh install memakai bentuk yang sama dengan tabel legacy.
CREATE TABLE IF NOT EXISTS public.match_invitations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id UUID NOT NULL REFERENCES public.matches(id) ON DELETE CASCADE,
  inviter_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  invitee_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status public.invitation_status NOT NULL DEFAULT 'pending',
  message TEXT,
  target_rating INTEGER,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at TIMESTAMPTZ,
  responded_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + INTERVAL '7 days'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT match_invitations_match_invitee_key UNIQUE (match_id, invitee_id)
);

-- Bersihkan constraint sisa percobaan versi lama (bila ada).
ALTER TABLE public.match_invitations
  DROP CONSTRAINT IF EXISTS chk_match_invitations_status;

-- Kolom baru untuk tabel legacy (no-op bila sudah ada).
ALTER TABLE public.match_invitations
  ADD COLUMN IF NOT EXISTS match_id UUID,
  ADD COLUMN IF NOT EXISTS inviter_id UUID,
  ADD COLUMN IF NOT EXISTS invitee_id UUID,
  ADD COLUMN IF NOT EXISTS target_rating INTEGER,
  ADD COLUMN IF NOT EXISTS queued_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS message TEXT,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- Legacy: expires_at NOT NULL tanpa default membuat insert baru gagal.
ALTER TABLE public.match_invitations
  ALTER COLUMN expires_at SET DEFAULT (now() + INTERVAL '7 days');

-- Legacy: status boleh NULL; samakan dengan default aplikasi.
UPDATE public.match_invitations
   SET status = 'pending'
 WHERE status IS NULL;

ALTER TABLE public.match_invitations
  ALTER COLUMN status SET NOT NULL;

-- Legacy: queued_at belum ada. Isi dari created_at lalu kunci NOT NULL.
UPDATE public.match_invitations
   SET queued_at = COALESCE(created_at, now())
 WHERE queued_at IS NULL;

ALTER TABLE public.match_invitations
  ALTER COLUMN queued_at SET DEFAULT now(),
  ALTER COLUMN queued_at SET NOT NULL;

-- Unique (match_id, invitee_id) untuk database yang belum memilikinya.
-- Dicek untuk constraint DAN unique index, agar tidak gagal bila index sudah
-- ada tanpa constraint bernama.
DO $do_unique$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM pg_constraint con
      JOIN pg_class c ON c.oid = con.conrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = 'match_invitations'
       AND con.contype = 'u'
       AND (
         SELECT array_agg(a.attname::text ORDER BY a.attname::text)
           FROM unnest(con.conkey) AS k(attnum)
           JOIN pg_attribute a
             ON a.attrelid = con.conrelid AND a.attnum = k.attnum
       ) = ARRAY['invitee_id', 'match_id']::text[]
  ) OR EXISTS (
    SELECT 1
      FROM pg_index i
      JOIN pg_class c ON c.oid = i.indrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relname = 'match_invitations'
       AND i.indisunique
       AND (
         SELECT array_agg(a.attname::text ORDER BY a.attname::text)
           FROM unnest(i.indkey) AS k(attnum)
           JOIN pg_attribute a
             ON a.attrelid = i.indrelid AND a.attnum = k.attnum
       ) = ARRAY['invitee_id', 'match_id']::text[]
  ) THEN
    RETURN;
  END IF;

  ALTER TABLE public.match_invitations
    ADD CONSTRAINT match_invitations_match_invitee_key
    UNIQUE (match_id, invitee_id);
END;
$do_unique$;

CREATE INDEX IF NOT EXISTS idx_match_invitations_match
  ON public.match_invitations (match_id, queued_at DESC);

-- Nama index lama bisa sudah dipakai untuk kolom lain; pakai nama unik.
CREATE INDEX IF NOT EXISTS idx_match_invitations_invitee_queued
  ON public.match_invitations (invitee_id, queued_at DESC);

-- RLS: pihak yang terlibat dan admin boleh membaca. Penulisan dilakukan lewat
-- service role di server (validasi kepemilikan di aplikasi).
ALTER TABLE public.match_invitations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS match_invitations_read ON public.match_invitations;
CREATE POLICY match_invitations_read ON public.match_invitations
  FOR SELECT TO authenticated
  USING (
    invitee_id = (select auth.uid())
    OR inviter_id = (select auth.uid())
    OR public.has_role((select auth.uid()), 'admin')
  );

COMMIT;
