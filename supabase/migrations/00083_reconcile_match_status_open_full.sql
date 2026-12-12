-- ============================================================================
-- 00083 — P2-4 (audit 2026-12): rekonsiliasi status open/full dengan roster
-- ============================================================================
-- Latar (P2-4): `buildMatchDetail` (match-service.ts) menurunkan status
-- open↔full dari roster confirmed (display override), sehingga UI bisa
-- berbeda dari baris DB. Override itu SENGAJA dipertahankan (Phase C:
-- listing memakai status efektif), tetapi DB harus tidak menumpuk divergensi.
--
-- Divergensi yang ditemukan 2026-12-08 (pasca Fase H): 12 match berstatus
-- `full` padahal slot sudah terbuka — akibat hard-delete peserta dummy yang
-- mengecilkan roster. Semantik aplikasi sendiri (updateMatchCapacity:
-- `status = finalCount >= capacity ? 'full' : 'open'`) menyatakan match
-- dengan slot tersedia adalah `open`.
--
-- Migrasi ini idempoten: hanya membalik baris yang benar-benar divergen,
-- dengan penghitungan yang sama dengan trigger 00077 / definisi status
-- efektif audit:
--   confirmed = left_at IS NULL AND (is_organizer
--               OR COALESCE(metadata->>'status','confirmed')='confirmed')
-- Batasan keamanan: hanya match tanpa hasil pertandingan (match_results)
-- yang dibalik — match dengan hasil tidak pernah boleh berubah statusnya di
-- sini. Match tanpa baris roster sama sekali dilewati (sudah konsisten).
-- ============================================================================

UPDATE public.matches m
SET status = CASE
               WHEN r.confirmed_cnt >= m.max_players THEN 'full'::public.match_status
               ELSE 'open'::public.match_status
             END
FROM (
  SELECT mp.match_id,
         count(*) FILTER (
           WHERE mp.is_organizer
              OR COALESCE(mp.metadata->>'status', 'confirmed') = 'confirmed'
         ) AS confirmed_cnt
  FROM public.match_participants mp
  WHERE mp.left_at IS NULL
  GROUP BY mp.match_id
) r
WHERE r.match_id = m.id
  AND m.status IN ('open', 'full')
  AND NOT EXISTS (
    SELECT 1 FROM public.match_results x WHERE x.match_id = m.id
  )
  AND (
    (m.status = 'full' AND r.confirmed_cnt < m.max_players)
    OR (m.status = 'open' AND r.confirmed_cnt >= m.max_players)
  );

-- Verifikasi (opsional): harus 0 baris setelah migrasi.
--   WITH roster AS (
--     SELECT match_id,
--            count(*) FILTER (WHERE is_organizer
--              OR COALESCE(metadata->>'status','confirmed')='confirmed') AS c
--     FROM public.match_participants WHERE left_at IS NULL GROUP BY match_id)
--   SELECT count(*) AS divergent
--   FROM public.matches m JOIN roster r ON r.match_id=m.id
--   WHERE m.status IN ('open','full')
--     AND NOT EXISTS (SELECT 1 FROM public.match_results x WHERE x.match_id=m.id)
--     AND ((m.status='open' AND r.c >= m.max_players)
--       OR (m.status='full' AND r.c < m.max_players));
