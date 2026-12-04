// Alur OAuth dan pemulihan kata sandi memakai satu callback yang sama:
// /auth/callback?next=<path>. Route itu menukar `code` menjadi sesi lalu
// meneruskan ke `next`.
//
// Untuk reset kata sandi, `next=/reset-password` sehingga setelah tautan email
// dibuka pemain langsung sampai di formulir ganti sandi DENGAN sesi aktif.
// Sebelumnya resetPasswordForEmail memakai redirectTo=/reset-password langsung,
// sehingga `code` tidak pernah ditukar dan halaman ganti sandi tidak muncul.
//
// PENTING: Supabase mengirim tautan pemulihan (dan implicit OAuth) dalam bentuk
// fragment:
//
//   /auth/callback?next=/reset-password#access_token=...&refresh_token=...&type=recovery
//
// Fragment tidak pernah dikirim ke server, jadi route callback hanya melihat
// `?next=/reset-password` tanpa `code`. Karena itu halaman /reset-password
// wajib bisa menangani token di fragment sendiri (detectSessionInUrl pada
// supabase-js). Jangan menganggap semua kunjungan tanpa `code` sebagai error.

/** Path formulir ganti kata sandi. */
export const PASSWORD_RECOVERY_PATH = "/reset-password";

/** Halaman cadangan yang menukar token verifikasi email di browser. */
export const EMAIL_VERIFICATION_PATH = "/auth/verify";

/** Hanya menerima path internal; selain itu jatuh ke /player. */
function safeInternalPath(next, fallback = "/player") {
  return typeof next === "string" && next.startsWith("/") && !next.startsWith("//")
    ? next
    : fallback;
}

/**
 * Membangun URL callback yang aman: hanya menerima path internal.
 *
 * Dipakai untuk OAuth, pemulihan kata sandi, DAN verifikasi email. Alasannya:
 * route server ini yang menjalankan sinkronisasi pasca-verifikasi (membuat
 * baris pemain, mencatat nomor WhatsApp dan referral, menandai terakhir login).
 * Tautan yang langsung ke halaman klien akan melewati semua itu.
 *
 * Pada alur PKCE yang dipakai aplikasi, Supabase mengembalikan `?code=...`,
 * sehingga penukaran sesi terjadi di server dan sinkronisasi di atas berjalan.
 */
export function buildAuthCallbackUrl(origin, next = "/player") {
  return `${String(origin).replace(/\/+$/, "")}/auth/callback?next=${encodeURIComponent(
    safeInternalPath(next)
  )}`;
}

/** Path tujuan setelah pemulihan kata sandi selesai. */
export function passwordRecoveryNext() {
  return PASSWORD_RECOVERY_PATH;
}
