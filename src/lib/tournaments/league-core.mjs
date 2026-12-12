// Kategori Liga Tennis Season 1 Makassar — sumber tunggal (dipakai UI, API,
// dan test).
//
// Tiga kategori:
//   1. Single Man
//   2. Double Man
//   3. Double Woman
//
// Turnamen adalah main event dari klasemen global: semua pertandingan yang
// hasilnya sudah dikonfirmasi — dibuat Host Komunitas maupun pemain biasa —
// masuk klasemen kategori. Delapan besar setiap kategori lolos ke Main Event.
// Tidak ada pendaftaran khusus; syarat tambahan Main Event diumumkan menyusul.
//
// Kelas MPR (beginner/intermediate) tetap ditampilkan sebagai informasi, tetapi
// tidak lagi menentukan kuota lolos. Untuk kategori ganda, MPR tim adalah
// rata-rata MPR kedua pemain.
//
// Semua kategori mensyaratkan BELUM pernah ikut PORDA/PORPROV/PON.

import { MPR_CATEGORIES } from "../rating/mpr-core.mjs";

export const LEAGUE_KEY = "liga-tennis-season-1-makassar";
export const LEAGUE_NAME = "Turnamen Tennis Season 1 Makassar";
export const LEAGUE_SEASON = "Season 1 2027";
export const LEAGUE_START_DATE = "2027-01-01";
export const LEAGUE_END_DATE = "2027-03-31";
export const LEAGUE_MAIN_EVENT_START = "2027-04-03";
export const LEAGUE_MAIN_EVENT_END = "2027-04-04";
/** Tanggal buka pendaftaran lama (dipertahankan untuk skrip seed). Tidak dipakai UI. */
export const LEAGUE_REGISTRATION_OPEN = "2026-12-01";
/** Tanggal tutup pendaftaran lama (dipertahankan untuk skrip seed). Tidak dipakai UI. */
export const LEAGUE_REGISTRATION_DEADLINE = "2026-12-31";
/** Tanpa batas kuota: tidak ada pendaftaran khusus lagi. */
export const LEAGUE_QUOTA = null;
/** Jumlah peserta/tim teratas setiap kategori yang lolos ke Main Event. */
export const LEAGUE_MAIN_EVENT_SLOTS = 8;

/**
 * Dua kelas MPR yang ditampilkan sebagai informasi. Pemain tidak memilih kelas
 * ini; nilainya dibentuk otomatis dari hasil pertandingan.
 */
export const LEAGUE_CLASSES = ["beginner", "intermediate"];

export const LEAGUE_CLASS_LABELS = {
  beginner: "Beginner",
  intermediate: "Intermediate",
};

/** Batas MPR kelas intermediate; di bawahnya beginner.
 *  Diambil dari batas tier Intermediate MPR supaya kelas liga dan tier MPR
 *  tidak pernah berbeda angka. */
export const LEAGUE_INTERMEDIATE_MIN_RATING = MPR_CATEGORIES.find(
  (category) => category.key === "intermediate"
).minRating;

/** Syarat keikutsertaan liga: BELUM pernah tampil di PORDA/PORPROV/PON. */
export const LEAGUE_ELIGIBILITY_STATEMENT = "Belum pernah mengikuti PORDA, PORPROV, atau PON.";

/**
 * Kelas MPR dari rating. Nilai tidak valid dianggap beginner agar pemain tanpa
 * rating tetap tampil di klasemen.
 */
export function leagueClassOfRating(rating) {
  const value = Number(rating);
  if (!Number.isFinite(value)) return "beginner";
  return value >= LEAGUE_INTERMEDIATE_MIN_RATING ? "intermediate" : "beginner";
}

export function leagueClassLabel(rating) {
  return LEAGUE_CLASS_LABELS[leagueClassOfRating(rating)] ?? "Beginner";
}

/**
 * MPR tim untuk klasemen: single memakai MPR pemain, ganda memakai rata-rata
 * MPR kedua pemain. Pemain tanpa rating diabaikan; bila tidak ada rating sama
 * sekali hasilnya null.
 */
export function leagueTeamRating(ratings) {
  const values = (Array.isArray(ratings) ? ratings : [])
    // Buang nilai kosong SEBELUM Number(): Number(null) adalah 0, yang akan
    // menyeret rata-rata tim ke bawah seolah pemainnya berating 0.
    .filter((value) => value !== null && value !== undefined && value !== "")
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value));
  if (values.length === 0) return null;
  return values.reduce((total, value) => total + value, 0) / values.length;
}

/** Pernyataan syarat turnamen (ditampilkan sebagai informasi, tanpa formulir). */
export function leagueEligibilityStatement() {
  return LEAGUE_ELIGIBILITY_STATEMENT;
}

export const LEAGUE_CATEGORIES = [
  {
    id: "mens_singles",
    label: "Single Man",
    shortLabel: "Tunggal Putra",
    doubles: false,
    genderRule: "male",
    slug: "league-q1-2027-mens-singles",
    eligibilityLabel: "Khusus pemain putra.",
  },
  {
    id: "mens_doubles",
    label: "Double Man",
    shortLabel: "Ganda Putra",
    doubles: true,
    genderRule: "male",
    slug: "league-q1-2027-mens-doubles",
    eligibilityLabel: "Khusus pemain putra, satu tim 2 pemain.",
  },
  {
    id: "womens_doubles",
    label: "Double Woman",
    shortLabel: "Ganda Putri",
    doubles: true,
    genderRule: "female",
    slug: "league-q1-2027-womens-doubles",
    eligibilityLabel: "Khusus pemain putri, satu tim 2 pemain.",
  },
];

export function leagueCategory(category) {
  return LEAGUE_CATEGORIES.find((entry) => entry.id === category) ?? null;
}

export function leagueCategoryLabel(category) {
  return leagueCategory(category)?.label ?? category ?? "Kategori";
}