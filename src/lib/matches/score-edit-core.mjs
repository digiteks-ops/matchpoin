// Status skor match Mexicano di panel rotasi dan scheduler host.
//
// Skor yang sudah tersimpan dulu terkunci permanen, sehingga salah ketik hanya
// bisa diperbaiki dari halaman detail match. Sekarang skor yang masih `pending`
// bisa dibuka lagi lewat status `editing`, lalu disimpan ulang.
//
// Aturannya murni (tanpa React/database) agar bisa diuji lewat `node --test`.

/** Status yang berarti skor sudah pernah dikirim ke server. */
export function isScoreLocked(status) {
  return status === "saved" || status === "editing";
}

/** Skor boleh dibuka kembali hanya bila sudah tersimpan dan id match diketahui. */
export function canEditScore(status, savedMatchId) {
  return status === "saved" && typeof savedMatchId === "string" && savedMatchId.length > 0;
}

/** Input skor boleh diketik selama belum dikirim dan tidak sedang menyimpan. */
export function canTypeScore(status) {
  return status === "idle" || status === "editing";
}

/** Label tombol simpan sesuai status draft. */
export function scoreButtonLabel(status) {
  if (status === "saving") return "Menyimpan...";
  if (status === "editing") return "Simpan Perubahan";
  if (status === "saved") return "Tersimpan";
  return "Simpan Skor";
}