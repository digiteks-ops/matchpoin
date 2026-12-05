/**
 * Aturan paginasi daftar pemain. Dipakai bersama oleh `/players`,
 * `/leaderboard`, dan API-nya supaya ukuran halaman tidak pernah berbeda.
 */
export const PLAYERS_PAGE_SIZE = 21;

/** `/leaderboard` menampilkan 15 pemain per halaman. */
export const LEADERBOARD_PAGE_SIZE = 15;

/** Batas atas `?limit=` yang diterima API (bukan ukuran halaman default). */
export const PLAYERS_MAX_PAGE_SIZE = 500;

/**
 * Membaca `?page=` dengan aman. Nilai kosong, nol, negatif, atau bukan angka
 * jatuh ke halaman 1 — tidak pernah melempar error.
 */
export function parsePageParam(value: string | null | undefined): number {
  if (value === null || value === undefined) return 1;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 1;
  const page = Math.trunc(parsed);
  return page >= 1 ? page : 1;
}

/** Jumlah halaman; dataset kosong tetap punya 1 halaman agar UI stabil. */
export function totalPagesFor(total: number, pageSize = PLAYERS_PAGE_SIZE): number {
  const size = pageSize > 0 ? Math.trunc(pageSize) : PLAYERS_PAGE_SIZE;
  const safeTotal = Number.isFinite(total) && total > 0 ? Math.trunc(total) : 0;
  return Math.max(1, Math.ceil(safeTotal / size));
}

/** Menjepit nomor halaman ke rentang 1..totalPages. */
export function clampPage(page: number, totalPages: number): number {
  if (!Number.isFinite(page)) return 1;
  const lastPage = Math.max(1, Math.trunc(totalPages));
  return Math.min(Math.max(1, Math.trunc(page)), lastPage);
}

/** Offset LIMIT/OFFSET (0-based) untuk sebuah halaman. */
export function pageOffset(page: number, pageSize = PLAYERS_PAGE_SIZE): number {
  const safePage = page >= 1 ? Math.trunc(page) : 1;
  return (safePage - 1) * pageSize;
}

/**
 * Nomor halaman yang ditampilkan tombol paginasi: selalu halaman pertama,
 * terakhir, dan sekitar halaman aktif; sisanya diringkas dengan elipsis.
 */
export function paginationItems(
  page: number,
  totalPages: number
): Array<number | "ellipsis"> {
  const last = Math.max(1, Math.trunc(totalPages));
  const current = clampPage(page, last);
  if (last <= 7) {
    return Array.from({ length: last }, (_, index) => index + 1);
  }

  const items: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(last - 1, current + 1);

  if (start > 2) items.push("ellipsis");
  for (let n = start; n <= end; n += 1) items.push(n);
  if (end < last - 1) items.push("ellipsis");
  items.push(last);
  return items;
}