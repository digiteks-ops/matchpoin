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

function normalizeOrigin(value) {
  return typeof value === "string" ? value.trim().replace(/\/+$/, "") : "";
}

function isLocalOrigin(value) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(value);
}

/**
 * Memilih domain yang dipakai di tautan referral.
 *
 * `NEXT_PUBLIC_SITE_URL` berisi domain publik produksi. Saat halaman dibuka
 * dari localhost (npm run dev), tautan tetap memakai localhost agar alur
 * referral bisa diuji lokal. Pada preview deployment, domain publik dipakai
 * supaya tautan yang disalin tidak mengarah ke URL preview.
 */
export function resolveReferralOrigin(configuredOrigin, currentOrigin) {
  const configured = normalizeOrigin(configuredOrigin);
  const current = normalizeOrigin(currentOrigin);
  if (isLocalOrigin(current)) return current;
  if (!configured) return current;
  if (current && !isLocalOrigin(current) && isLocalOrigin(configured)) {
    return current;
  }
  return configured;
}