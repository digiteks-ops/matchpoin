// Tingkatan kategori MPR (MatchPoin Rating) yang dipakai di seluruh aplikasi.
//
//   Novice            0 – 1.999
//   Beginner          2.000 – 2.999
//   Intermediate      3.000 – 3.499
//   Upper Intermediate 3.500 – 3.999
//   Advanced          4.000 – 4.999
//
// Batas aslinya ada di satu tempat: MPR_CATEGORIES (src/lib/rating/mpr-core.mjs).
// File ini hanya menyusun ulang bentuknya untuk UI, supaya batas kategori tidak
// pernah berbeda antara mesin rating, direktori pemain, dan leaderboard.

import { MPR_CATEGORIES, MPR_MIN_RATING } from "./mpr-core.mjs";

export const RATING_TIERS = MPR_CATEGORIES.map((category) => ({
  level: category.key,
  label: category.label,
  min: category.minRating,
  max: category.maxRating,
  rangeLabel: category.rangeLabel,
  description: category.description,
}));

function formatRange(min, max) {
  return `${min.toLocaleString("id-ID")} – ${max.toLocaleString("id-ID")}`;
}

/** Rentang yang ditampilkan di UI, mis. "4.000 – 8.000". */
export const RATING_TIER_RANGES = Object.fromEntries(
  RATING_TIERS.map((tier) => [tier.level, tier.rangeLabel ?? formatRange(tier.min, tier.max)])
);

export const RATING_TIER_LEVELS = RATING_TIERS.map((tier) => tier.level);

function toRating(value) {
  const rating = Number(value);
  return Number.isFinite(rating) ? rating : MPR_MIN_RATING;
}

/** Kategori dari sebuah rating; nilai tidak valid dianggap Beginner (1000). */
export function ratingTierOf(rating) {
  const value = toRating(rating);
  for (const tier of RATING_TIERS) {
    if (value <= tier.max) return tier.level;
  }
  return RATING_TIERS[RATING_TIERS.length - 1].level;
}

/** Label tampilan kategori, mis. "Intermediate". */
export function ratingTierLabel(rating) {
  const level = ratingTierOf(rating);
  return RATING_TIERS.find((tier) => tier.level === level)?.label ?? "Beginner";
}

/**
 * True bila pemain masuk filter tingkat tertentu. `selected` bernilai "all"
 * atau kosong berarti tanpa filter. Pencocokan memakai RATING, bukan level
 * yang dipilih pemain saat mendaftar, sesuai aturan filter di /players.
 */
export function matchesRatingTier(selected, rating) {
  if (!selected || selected === "all") return true;
  return ratingTierOf(rating) === String(selected).trim().toLowerCase();
}

/** Opsi untuk <select>/tombol filter: Semua Level + 5 kategori MPR. */
export const RATING_TIER_OPTIONS = [
  { value: "all", label: "Semua Level" },
  ...RATING_TIERS.map((tier) => ({ value: tier.level, label: tier.label })),
];
