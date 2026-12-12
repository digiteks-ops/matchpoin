/**
 * Aturan alur TANTANGAN (Phase 4 PART 1).
 *
 * Modul murni (hanya dependensi pada modul murni lain) supaya bisa diuji
 * lewat `node --test` dan dipakai bersama oleh service server, route API,
 * dan UI.
 */

import { formatRatingValue } from "../players/player-name-core.mjs";

/** Maksimum tantangan aktif (belum dijawab) per pemain. */
export const MAX_ACTIVE_CHALLENGES = 5;

/**
 * Anti rating-farming: batas pertandingan ranked antara dua pemain yang sama.
 * Dua pertandingan dalam 7 hari masih wajar (mis. lanjutan atau sparring),
 * jadi blokir baru berlaku pada pertandingan ketiga.
 */
export const SAME_PAIR_WINDOW_DAYS = 7;
export const SAME_PAIR_MAX_MATCHES = 3;

/** Ambang lonjakan MPR yang ditandai untuk ditinjau admin. */
export const RATING_JUMP_ALERT = 60;

/** Status pertandingan yang masih dihitung sebagai tantangan aktif. */
const ACTIVE_CHALLENGE_STATUSES = new Set(["open", "full"]);

/** Status yang tidak boleh lagi diubah pemain. */
const TERMINAL_STATUSES = new Set(["cancelled", "completed", "expired", "declined", "confirmed", "rejected"]);

export function isActiveChallengeStatus(status) {
  return ACTIVE_CHALLENGE_STATUSES.has(status);
}

export function isTerminalMatchStatus(status) {
  return TERMINAL_STATUSES.has(status);
}

/**
 * Menghitung waktu mulai pertandingan (zona Asia/Makassar, UTC+8).
 * `match_date` berformat YYYY-MM-DD dan `start_time` HH:mm[:ss].
 * Mengembalikan `null` bila format tidak valid.
 */
export function matchStartInstant(matchDate, startTime) {
  if (typeof matchDate !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(matchDate)) return null;
  if (typeof startTime !== "string" || !/^\d{2}:\d{2}(:\d{2})?$/.test(startTime)) return null;
  const normalized = startTime.length === 5 ? `${startTime}:00` : startTime;
  const instant = new Date(`${matchDate}T${normalized}+08:00`);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

/**
 * Tantangan kedaluwarsa begitu jadwalnya lewat tanpa diterima lawan.
 * Tidak ada batas jumlah hari tetap: jadwal pertandingan itu sendiri batasnya.
 */
export function isChallengeExpired(matchDate, startTime, now = new Date()) {
  const start = matchStartInstant(matchDate, startTime);
  if (!start) return false;
  return now.getTime() >= start.getTime();
}

/**
 * Apakah pemain boleh menerima/menolak tantangan ini?
 * Semua pemeriksaan ini juga diulang di server sebelum menulis ke database.
 */
export function canRespondToChallenge(input) {
  const { status, isChallenge, isInvitee, participantStatus, matchDate, startTime, now } = input ?? {};
  if (!isChallenge) return { allowed: false, reason: "not_challenge", message: "Pertandingan ini bukan tantangan." };
  if (!isInvitee) return { allowed: false, reason: "not_invitee", message: "Tantangan ini bukan untuk Anda." };
  if (participantStatus !== "invited") {
    return { allowed: false, reason: "already_answered", message: "Tantangan ini sudah Anda tanggapi." };
  }
  if (isTerminalMatchStatus(status)) {
    return { allowed: false, reason: "closed", message: "Tantangan ini sudah tidak aktif." };
  }
  if (!isActiveChallengeStatus(status)) {
    return { allowed: false, reason: "closed", message: "Tantangan ini sudah tidak aktif." };
  }
  if (isChallengeExpired(matchDate, startTime, now ?? new Date())) {
    return { allowed: false, reason: "expired", message: "Tantangan ini sudah kedaluwarsa." };
  }
  return { allowed: true, reason: null, message: null };
}

/**
 * Rentang MPR untuk Open Match. `min`/`max` kosong berarti tanpa batas.
 * Urutan yang terbalik ditukar supaya input tidak pernah membuat rentang mustahil.
 */
export function normalizeRatingRange(minRating, maxRating) {
  const min = Number.isFinite(Number(minRating)) && Number(minRating) > 0 ? Math.round(Number(minRating)) : 0;
  const max = Number.isFinite(Number(maxRating)) && Number(maxRating) > 0 ? Math.round(Number(maxRating)) : 0;
  if (min && max && min > max) return { min: max, max: min };
  return { min, max };
}

export function isWithinRatingRange(rating, minRating, maxRating) {
  const value = Number(rating);
  if (!Number.isFinite(value)) return false;
  const { min, max } = normalizeRatingRange(minRating, maxRating);
  if (min > 0 && value < min) return false;
  if (max > 0 && value > max) return false;
  return true;
}

export function ratingRangeLabel(minRating, maxRating) {
  const { min, max } = normalizeRatingRange(minRating, maxRating);
  // Pemisah ribuan id-ID (audit 2026-12 P1-8): "Disarankan MPR 1.000–1.400".
  // Batas 0/4999 dianggap "tidak dibatasi" (Phase 2 audit: MPR rekomendasi).
  const minLabel = min > 0 ? formatRatingValue(min) : null;
  const maxLabel = max > 0 && max < 4999 ? formatRatingValue(max) : null;
  if (!minLabel && !maxLabel) return "Semua level";
  if (minLabel && maxLabel) return `Disarankan MPR ${minLabel}–${maxLabel}`;
  if (minLabel) return `Disarankan MPR ≥ ${minLabel}`;
  return `Disarankan MPR ≤ ${maxLabel}`;
}

/**
 * Batas anti-farming: pasangan yang sama maksimal 2 pertandingan dalam 7 hari
 * dianggap wajar; pemeriksaan ini baru menandai pertandingan ketiga.
 * `recentPairs` adalah daftar `{ opponentId, playedAt }` (ISO string/Date).
 */
export function exceedsPairLimit(recentMatches, now = new Date()) {
  if (!Array.isArray(recentMatches)) return false;
  const windowMs = SAME_PAIR_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const inWindow = recentMatches.filter((entry) => {
    const at = entry?.playedAt instanceof Date ? entry.playedAt : new Date(entry?.playedAt ?? 0);
    if (Number.isNaN(at.getTime())) return false;
    return now.getTime() - at.getTime() <= windowMs;
  });
  return inWindow.length >= SAME_PAIR_MAX_MATCHES;
}

/** Label status untuk badge di UI (Bahasa Indonesia). */
export const CHALLENGE_STATUS_LABELS = {
  open: "Menunggu Jawaban",
  full: "Siap Dimainkan",
  pending: "Menunggu Konfirmasi Hasil",
  confirmed: "Selesai",
  disputed: "Disanggah",
  rejected: "Hasil Ditolak",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  expired: "Kedaluwarsa",
  declined: "Ditolak",
  in_progress: "Berlangsung",
};

export function challengeStatusLabel(status) {
  return CHALLENGE_STATUS_LABELS[status] ?? status ?? "-";
}
