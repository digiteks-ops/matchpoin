// Aturan daftar pertandingan di /admin/settings?tab=matches.
//
// Satu sumber kebenaran untuk ukuran halaman dan pembersihan kata kunci, dipakai
// bersama oleh layanan server (src/lib/supabase/admin-service.ts) dan tes.

/** Daftar pertandingan admin menampilkan paling banyak 20 baris per halaman. */
export const ADMIN_MATCHES_PAGE_SIZE = 20;

/** Batas panjang kata kunci pencarian (karakter). */
export const ADMIN_MATCH_SEARCH_MAX_LENGTH = 80;

/**
 * Membersihkan kata kunci pencarian agar aman dipakai di filter PostgREST
 * `or()`. Koma, kurung, bintang, backslash, dan wildcard `%`/`_` dibuang karena
 * merusak sintaks filter; sisanya dirapikan spasinya.
 */
export function sanitizeAdminMatchSearch(value) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[,()*%_\\]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, ADMIN_MATCH_SEARCH_MAX_LENGTH);
}

/** Ukuran halaman yang dipakai server: minimal 1, maksimal 20. */
export function clampAdminMatchPageSize(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return ADMIN_MATCHES_PAGE_SIZE;
  const size = Math.trunc(numeric);
  if (size < 1) return ADMIN_MATCHES_PAGE_SIZE;
  return Math.min(ADMIN_MATCHES_PAGE_SIZE, size);
}

/** Nomor halaman yang aman (minimal 1). */
export function clampAdminMatchPage(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 1;
  const page = Math.trunc(numeric);
  return page >= 1 ? page : 1;
}

/** Jumlah halaman; dataset kosong tetap 1 halaman agar UI stabil. */
export function adminMatchTotalPages(total, pageSize = ADMIN_MATCHES_PAGE_SIZE) {
  const size = clampAdminMatchPageSize(pageSize);
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0;
  return Math.max(1, Math.ceil(safeTotal / size));
}
