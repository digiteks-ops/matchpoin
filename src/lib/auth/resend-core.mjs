// Kirim ulang tautan verifikasi email.
//
// Sebelumnya halaman Daftar hanya menampilkan "Kami sudah mengirim tautan
// verifikasi" tanpa jalan keluar bila email tidak sampai (SMTP belum diatur,
// masuk folder Spam, atau tautannya sudah kedaluwarsa). Pemain terjebak: akun
// sudah dibuat tetapi tidak bisa masuk karena email belum dikonfirmasi.
//
// Batas cooldown mencegah pemain menekan tombol berkali-kali dan menghabiskan
// kuota email Supabase (mailer bawaan hanya melayani beberapa email per jam).

/** Jeda minimum antar permintaan kirim ulang, dalam detik. */
export const RESEND_COOLDOWN_SECONDS = 60;

/**
 * Sisa detik sebelum tombol kirim ulang boleh ditekan lagi.
 * `lastSentAt` adalah waktu (ms) permintaan terakhir; null/undefined berarti
 * belum pernah mengirim.
 *
 * Gagal-tertutup: nilai yang tidak masuk akal (NaN, jam perangkat mundur)
 * menghasilkan cooldown penuh, bukan 0. Membuka tombol karena data waktu rusak
 * akan menghabiskan kuota email penyedia.
 */
export function resendCooldownRemaining(lastSentAt, now = Date.now()) {
  if (lastSentAt === null || lastSentAt === undefined) return 0;
  if (!Number.isFinite(lastSentAt) || !Number.isFinite(now)) return RESEND_COOLDOWN_SECONDS;

  const elapsed = Math.floor((now - lastSentAt) / 1000);
  // Jam mundur: perlakukan sebagai "baru saja mengirim".
  if (elapsed < 0) return RESEND_COOLDOWN_SECONDS;
  return Math.max(0, RESEND_COOLDOWN_SECONDS - elapsed);
}

/** Pesan Indonesia untuk kegagalan `supabase.auth.resend`. */
export function mapResendError(message) {
  const lower = String(message ?? "").toLowerCase();

  if (
    lower.includes("rate limit") ||
    lower.includes("too many") ||
    lower.includes("email rate")
  ) {
    return "Batas pengiriman email tercapai. Tunggu beberapa menit lalu coba lagi.";
  }
  if (lower.includes("already confirmed") || lower.includes("email already confirmed")) {
    return "Email ini sudah diverifikasi. Silakan masuk.";
  }
  if (lower.includes("user not found") || lower.includes("not found")) {
    return "Email ini belum terdaftar. Silakan daftar terlebih dahulu.";
  }
  return "Gagal mengirim ulang email verifikasi. Coba lagi beberapa saat.";
}

/**
 * Apakah pesan error mentah Supabase berarti "email belum dikonfirmasi".
 * Dipakai halaman Masuk untuk menampilkan tombol kirim ulang, bukan sekadar
 * menyuruh pemain memeriksa kotak masuk yang mungkin memang kosong.
 */
export function isEmailNotConfirmedError(message) {
  return String(message ?? "").toLowerCase().includes("email not confirmed");
}
