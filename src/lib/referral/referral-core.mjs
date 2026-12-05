// Shared helpers for host referral links. Codes are stored uppercase and only
// contain letters/digits so they can survive URL copying and manual entry.

export function normalizeReferralCode(value) {
  if (typeof value !== "string") return "";
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 16);
}

export function isReferralCode(value) {
  const code = normalizeReferralCode(value);
  return code.length >= 4 && code.length <= 16;
}

/** Path relatif untuk tombol/link di UI. */
export function referralSignupPath(code) {
  const normalized = normalizeReferralCode(code);
  return normalized ? `/register?ref=${encodeURIComponent(normalized)}` : "/register";
}

/** URL lengkap untuk disalin ke WhatsApp/media sosial. */
export function referralSignupUrl(origin, code) {
  const base = typeof origin === "string" ? origin.replace(/\/+$/, "") : "";
  return `${base}${referralSignupPath(code)}`;
}

/**
 * Tautan referral komunitas. Hanya tautan yang dibuat dari dasbor host yang
 * membawa `autoJoin=1`; tautan tanpa penanda itu tetap mencatat referral tetapi
 * tidak menggabungkan penerimanya secara otomatis.
 *
 * Halaman `/r/<kode>` tidak lagi melakukan efek samping saat dirender. Aksi
 * bergabung dijalankan lewat POST dari komponen klien setelah halaman benar-
 * benar dibuka, sehingga prefetch tautan tidak pernah membuat keanggotaan.
 */
export function referralJoinPath(code, options = {}) {
  const normalized = normalizeReferralCode(code);
  if (!normalized) return "/communities";
  const path = `/r/${encodeURIComponent(normalized)}`;
  return options.autoJoin ? `${path}?autoJoin=1` : path;
}

/** URL lengkap tautan referral komunitas. */
export function referralJoinUrl(origin, code, options = {}) {
  const base = typeof origin === "string" ? origin.replace(/\/+$/, "") : "";
  return `${base}${referralJoinPath(code, options)}`;
}

/**
 * Tautan berbagi pertandingan yang sekaligus membawa kode referral host.
 * `join=1` membuat penerima tautan otomatis mengajukan permohonan bergabung ke
 * laga (status pending, bukan langsung menjadi peserta); `ref` mencatat
 * komunitas penyelenggara laga, bukan komunitas orang yang membagikan tautan.
 */
export function matchSharePath(matchId, code) {
  const id = typeof matchId === "string" ? matchId.trim() : "";
  if (!id) return "";
  const path = `/matches/${encodeURIComponent(id)}?join=1`;
  const normalized = normalizeReferralCode(code);
  return normalized ? `${path}&ref=${encodeURIComponent(normalized)}` : path;
}

/** URL lengkap berbagi pertandingan (dipakai tombol Salin/WhatsApp). */
export function matchShareUrl(origin, matchId, code) {
  const base = typeof origin === "string" ? origin.replace(/\/+$/, "") : "";
  return `${base}${matchSharePath(matchId, code)}`;
}

function normalizeOrigin(value) {
  return typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
}

function isLocalOrigin(value) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(value);
}

/**
 * Memilih domain yang dipakai di tautan referral dan QR-nya.
 *
 * `NEXT_PUBLIC_SITE_URL` berisi domain publik produksi. Domain publik itu
 * selalu menang supaya tautan/QR yang disalin host tidak pernah berisi
 * localhost atau URL preview deployment. Origin permintaan hanya dipakai
 * sebagai cadangan bila domain publik belum dikonfigurasi.
 */
export function resolveReferralOrigin(configuredOrigin, currentOrigin) {
  const configured = normalizeOrigin(configuredOrigin);
  const current = normalizeOrigin(currentOrigin);
  if (configured && !isLocalOrigin(configured)) return configured;
  if (current && !isLocalOrigin(current)) return current;
  return configured || current;
}