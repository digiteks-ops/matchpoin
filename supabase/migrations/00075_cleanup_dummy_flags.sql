-- ============================================================================
-- 00075: Cleanup T1 — flag akun uji via pola email (sembunyikan, bukan hapus).
--
-- Audit 2026-12 (§2.5 tier T1, disetujui owner): 22 akun uji yang dibuat oleh
-- skrip seed / pendaftaran massal masih ber-flag is_dummy OFF, sehingga mereka
-- tampil di direktori pemain dan leaderboard publik. Migrasi ini menyalakan
-- flag di kedua tabel (users + player_profiles) TANPA menghapus data apa pun.
--
-- Sengaja TIDAK disentuh:
--   - 4 akun @makassar.id (ambigu — P3-1, konfirmasi owner dulu);
--   - 5 host admin.komunitas1-5 (aktivitas nyata);
--   - aabdiar & matchpoin.id (admin).
--
-- Sisi aplikasi: query publik (direktori, leaderboard, pencarian chat, halaman
-- profil) menyaring is_dummy sejak Phase D; lookup internal (nama peserta di
-- kartu/riwayat) tidak difilter supaya riwayat laga lama tetap terbaca.
--
-- Idempoten: hanya menyentuh baris dengan is_dummy = false.
-- ============================================================================

BEGIN;

UPDATE public.users
SET is_dummy = true
WHERE is_dummy = false
  AND (
    email ~* '^demo\.player'
    OR email ~* '^player[0-9]+@gmail\.com$'
    OR email = 'test.dummy.auth@matchpoin.id'
  );

UPDATE public.player_profiles p
SET is_dummy = true
FROM public.users u
WHERE p.user_id = u.id
  AND p.is_dummy = false
  AND u.is_dummy = true;

COMMIT;
