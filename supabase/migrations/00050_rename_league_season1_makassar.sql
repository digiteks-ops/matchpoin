-- Liga Tennis Season 1 Makassar
--
-- 1. Ganti nama liga yang tampil di UI dan hapus sisa penamaan lama.
-- 2. Nonaktifkan baris liga di luar tiga kategori resmi (mis. Double Mix).
-- 3. Samakan nama turnamen per kategori dengan nama liga baru.
--
-- Turnamen adalah main event dari pertandingan kualifikasi yang dicatat Host
-- Komunitas. Perhitungan 8 besar per kategori dilakukan di aplikasi
-- (`src/lib/tournaments/qualification-core.mjs`) dari `matches.community_id`
-- yang hasilnya sudah dikonfirmasi.

UPDATE public.tournaments
SET league_name = 'Liga Tennis Season 1 Makassar'
WHERE league_key = 'ika17-2027'
   OR league_name ILIKE '%IKA17%';

UPDATE public.tournaments
SET league_key = 'liga-tennis-season-1-makassar'
WHERE league_key = 'ika17-2027';

-- Nama turnamen (termasuk baris lama yang sudah nonaktif) tidak boleh lagi
-- menyebut penamaan lama.
UPDATE public.tournaments
SET name = REPLACE(REPLACE(name, 'Liga Tennis IKA17', 'Liga Tennis Season 1 Makassar'), 'IKA17', 'Season 1 Makassar')
WHERE name ILIKE '%IKA17%';

UPDATE public.tournaments
SET season = 'Season 1 2027'
WHERE league_key = 'liga-tennis-season-1-makassar';

-- Double Mix dan varian kategori lama tidak lagi dibuka sebagai liga.
UPDATE public.tournaments
SET is_league = false,
    status = 'cancelled'
WHERE is_league = true
  AND (category IS NULL OR category NOT IN ('mens_singles', 'mens_doubles', 'womens_doubles'));

UPDATE public.tournaments
SET name = 'Liga Tennis Season 1 Makassar — ' ||
  CASE category
    WHEN 'mens_singles' THEN 'Single Man'
    WHEN 'mens_doubles' THEN 'Double Man'
    WHEN 'womens_doubles' THEN 'Double Woman'
    ELSE 'Turnamen'
  END
WHERE is_league = true
  AND league_key = 'liga-tennis-season-1-makassar'
  AND category IN ('mens_singles', 'mens_doubles', 'womens_doubles');