/**
 * Aturan visibilitas pertandingan pada daftar "tersedia" (/matches).
 *
 * Pertandingan yang sudah PENUH tidak boleh muncul di daftar pertandingan
 * tersedia secara default — daftar itu dimaksudkan untuk laga yang masih bisa
 * diikuti. Laga penuh tetap bisa dilihat lewat filter eksplisit ("tampilkan
 * yang penuh"), riwayat, manajemen host, dan aktivitas pemain.
 *
 * Modul ini murni: tanpa akses jaringan maupun "sekarang" implisit, sehingga
 * hasilnya bisa diuji langsung dengan data contoh.
 */

/**
 * Menentukan sebuah pertandingan boleh tampil di daftar tersedia atau tidak.
 *
 * @param {string} status            Status efektif pertandingan setelah hydration
 *                                   ("open" | "full" | ...).
 * @param {object} [options]
 * @param {boolean} [options.includeFull]  Bila true, pertandingan penuh juga
 *                                   ditampilkan (filter opt-in). Default false.
 * @returns {boolean} true bila pertandingan boleh tampil.
 */
export function isInAvailableListing(status, { includeFull = false } = {}) {
  if (includeFull === true) return true;
  return status !== "full";
}

/**
 * Menyaring daftar pertandingan menjadi hanya yang boleh tampil di daftar
 * tersedia. Menghormati opt-in `includeFull`.
 *
 * @template {{ status?: string }} T
 * @param {T[]} matches
 * @param {object} [options]
 * @param {boolean} [options.includeFull]
 * @returns {T[]}
 */
export function filterAvailableListing(matches, { includeFull = false } = {}) {
  const list = Array.isArray(matches) ? matches : [];
  return list.filter((match) => isInAvailableListing(match?.status, { includeFull }));
}

/**
 * Pertandingan buatan skrip seed ditandai `metadata.seed = "dummy"`
 * (lihat migrasi 00039). Laga seperti ini tidak boleh tampil di permukaan
 * publik (daftar pertandingan & jadwal beranda), tetapi tetap ada di riwayat,
 * manajemen host, dan aktivitas pemain.
 *
 * @param {{ metadata?: unknown } | null | undefined} match
 * @returns {boolean} true bila laga merupakan data seed/uji.
 */
export function isSeedMatch(match) {
  const metadata = match?.metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return false;
  return metadata.seed === "dummy";
}

/**
 * Membuang pertandingan seed dari sebuah daftar.
 *
 * @template {{ metadata?: unknown }} T
 * @param {T[]} matches
 * @returns {T[]}
 */
export function filterSeedMatches(matches) {
  const list = Array.isArray(matches) ? matches : [];
  return list.filter((match) => !isSeedMatch(match));
}
