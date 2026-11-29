// Format nama pemain untuk seluruh aplikasi: "Nama (Rating)".
//
// Satu sumber kebenaran supaya leaderboard, pertandingan, turnamen, liga,
// daftar pemain, chat, dan notifikasi menampilkan pemain dengan cara yang sama.
// Rating yang tidak diketahui tidak menghasilkan tanda kurung kosong.

export const PLAYER_NAME_FALLBACK = "Pemain";

/** Nama yang aman ditampilkan: string tidak kosong, atau fallback. */
export function playerNameBase(name) {
  if (typeof name !== "string") return PLAYER_NAME_FALLBACK;
  const trimmed = name.trim();
  return trimmed.length > 0 ? trimmed : PLAYER_NAME_FALLBACK;
}

/** Rating bulat untuk tampilan; null bila tidak diketahui atau tidak valid. */
export function formatRatingValue(rating) {
  if (rating === null || rating === undefined) return null;
  if (typeof rating === "string" && rating.trim() === "") return null;
  const value = Number(rating);
  if (!Number.isFinite(value)) return null;
  return Math.round(value);
}

/** "Abdi Wahab (1300)". Rating null/tidak valid menghasilkan nama saja. */
export function formatPlayerName(name, rating) {
  const base = playerNameBase(name);
  const value = formatRatingValue(rating);
  return value === null ? base : `${base} (${value})`;
}

/**
 * Gabungkan beberapa pemain dalam satu baris, mis. "Abdi (1300) & Rizky (1250)".
 * `entries` berisi objek { name, rating } (atau string nama tanpa rating).
 */
export function formatPlayerNames(entries, separator = " & ") {
  const list = Array.isArray(entries) ? entries : [];
  if (list.length === 0) return PLAYER_NAME_FALLBACK;
  return list
    .map((entry) =>
      typeof entry === "string"
        ? formatPlayerName(entry, null)
        : formatPlayerName(entry?.name, entry?.rating)
    )
    .join(separator);
}

/** Inisial dari nama saja (tanpa rating) untuk avatar. */
export function playerNameInitials(name) {
  const base = playerNameBase(name);
  const parts = base.split(/\s+/).filter(Boolean);
  return parts
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
}
