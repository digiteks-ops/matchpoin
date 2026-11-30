/**
 * MPR — MatchPoin Rating engine (v3, berbasis persentase game).
 * Thin typed wrapper around the shared mpr-core module so the Supabase app,
 * the admin simulation, and CLI scripts all use the same formula.
 *
 * Alur satu pertandingan terkonfirmasi:
 *   1. `evaluateMatchForMpr` memvalidasi hasil dan menghitung rating performa
 *      (match performance rating) tiap pemain.
 *   2. Service memanggil `recalculateFromHistory` untuk setiap pemain dengan
 *      seluruh riwayat laga validnya (maks. 30 laga / 12 bulan) — MPR pemain
 *      adalah rata-rata tertimbang riwayatnya, bukan rating performa terakhir.
 */

import {
  MPR_ALGORITHM_VERSION,
  MPR_ANCHOR_WEIGHTS,
  MPR_CATEGORIES,
  MPR_DEFAULT_INITIAL_RATING,
  MPR_DEFAULT_RATING,
  MPR_DIFF_SCALE,
  MPR_EXCLUSION_REASONS,
  MPR_GAP_EXCLUSION,
  MPR_INITIAL_RATINGS,
  MPR_MAX_RATING,
  MPR_MIN_GAMES_VALID,
  MPR_MIN_RATING,
  MPR_PLAYER_LEVELS,
  MPR_RELIABILITIES,
  MPR_RELIABLE_MATCHES,
  MPR_STARTING_RATING,
  MPR_WEIGHT_NEWEST,
  MPR_WEIGHT_OLDEST,
  MPR_WINDOW_MATCHES,
  MPR_WINDOW_MONTHS,
  calculateMatchRatings,
  gamePercentage,
  matchPerformanceRating,
  mprCategory,
  mprCategoryDescription,
  mprCategoryLabel,
  mprCategoryOf,
  mprClampRating,
  mprExclusionLabel,
  mprFormatRating,
  mprInitialRating,
  mprOpponentReliabilityWeight,
  mprReliability,
  mprReliabilityDescription,
  mprReliabilityLabel,
  normalizeMatchGames,
  recalculatePlayerMpr,
  recencyWeightFor,
  validateMatchForMpr,
} from "./mpr-core.mjs";

export {
  MPR_ALGORITHM_VERSION,
  MPR_ANCHOR_WEIGHTS,
  MPR_CATEGORIES,
  MPR_DEFAULT_INITIAL_RATING,
  MPR_DEFAULT_RATING,
  MPR_DIFF_SCALE,
  MPR_EXCLUSION_REASONS,
  MPR_GAP_EXCLUSION,
  MPR_INITIAL_RATINGS,
  MPR_MAX_RATING,
  MPR_MIN_GAMES_VALID,
  MPR_MIN_RATING,
  MPR_PLAYER_LEVELS,
  MPR_RELIABILITIES,
  MPR_RELIABLE_MATCHES,
  MPR_STARTING_RATING,
  MPR_WEIGHT_NEWEST,
  MPR_WEIGHT_OLDEST,
  MPR_WINDOW_MATCHES,
  MPR_WINDOW_MONTHS,
  calculateMatchRatings,
  gamePercentage,
  matchPerformanceRating,
  mprCategory,
  mprCategoryDescription,
  mprCategoryLabel,
  mprCategoryOf,
  mprClampRating,
  mprExclusionLabel,
  mprFormatRating,
  mprInitialRating,
  mprOpponentReliabilityWeight,
  mprReliability,
  mprReliabilityDescription,
  mprReliabilityLabel,
  normalizeMatchGames,
  recalculatePlayerMpr,
  recencyWeightFor,
  validateMatchForMpr,
};

export type MprCategory =
  | "Pemula Baru (Novice)"
  | "Pemula / Rekreasi (Beginner)"
  | "Menengah (Intermediate)"
  | "Menengah Atas (Strong Club)"
  | "Mahir (Advanced)";

export interface RatingCategoryInfo {
  category: MprCategory;
  key: string;
  minRating: number;
  maxRating: number;
  rangeLabel: string;
  description: string;
}

export const RATING_CATEGORIES: RatingCategoryInfo[] = MPR_CATEGORIES.map((category) => ({
  category: category.label as MprCategory,
  key: category.key,
  minRating: category.minRating,
  maxRating: category.maxRating,
  rangeLabel: category.rangeLabel,
  description: category.description,
}));

/**
 * Returns the MPR category label for a given rating value.
 */
export function getRatingCategory(rating: number): MprCategory {
  return mprCategoryLabel(rating) as MprCategory;
}

// ---------------------------------------------------------------------------
// Alasan perubahan rating (rating_history.change_reason, varchar(50))
// ---------------------------------------------------------------------------

/** Versi pendek alasan pengecualian agar muat di kolom change_reason (50 char). */
const SHORT_EXCLUSION_REASONS: Record<string, string> = {
  walkover: "Walkover (WO) tidak dihitung.",
  retired: "Laga tidak selesai (retired).",
  cancelled: "Pertandingan dibatalkan.",
  invalid_score: "Skor tidak valid.",
  min_games: "Game terlalu sedikit (<4).",
  rating_gap: "Selisih MPR \u2265 2000, favorit menang.",
};

export function shortExclusionReason(reason: string | null | undefined): string {
  if (!reason) return "Tidak dihitung untuk MPR.";
  return SHORT_EXCLUSION_REASONS[reason] ?? mprExclusionLabel(reason).slice(0, 50);
}

function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  return `${Math.round(value * 100)}%`;
}

/**
 * Generates a clear Indonesian explanation for an MPR rating change (≤ 50 char).
 */
export function generateIndonesianRatingReason(params: {
  counted: boolean;
  exclusionReason?: string | null;
  ratingBefore: number;
  ratingAfter: number;
  gamePercentage?: number | null;
  isUpset?: boolean;
}): string {
  if (!params.counted) {
    return shortExclusionReason(params.exclusionReason ?? null);
  }
  const delta = params.ratingAfter - params.ratingBefore;
  const sign = delta >= 0 ? `+${delta}` : `${delta}`;
  const base = `${sign} (game ${formatPercent(params.gamePercentage ?? null)})`;
  if (params.isUpset && base.length <= 42) {
    return `${base} upset`;
  }
  return base.slice(0, 50);
}

// ---------------------------------------------------------------------------
// Evaluasi satu pertandingan
// ---------------------------------------------------------------------------

export interface MprMatchPlayer {
  userId: string;
  /** MPR pemain SEBELUM pertandingan ini dihitung. */
  rating: number;
  /** Jumlah laga valid di jendela penilaian sebelum pertandingan ini. */
  validMatches: number;
  /** Jangkar kalibrasi (rating awal saat mendaftar). */
  initialRating?: number;
}

export interface MprMatchInput {
  matchType: string;
  matchDate: string | Date;
  side1: { players: MprMatchPlayer[]; games: number | null };
  side2: { players: MprMatchPlayer[]; games: number | null };
  winnerSide: 1 | 2;
  isWalkover?: boolean;
  isRetired?: boolean;
  isCancelled?: boolean;
}

export interface MprPlayerMatchOutcome {
  userId: string;
  ratingBefore: number;
  /** Rating performa laga (MPR_laga); null bila laga tidak dihitung. */
  performanceRating: number | null;
  gamePercentage: number | null;
  opponentRating: number | null;
  opponentWeight: number | null;
  counted: boolean;
  exclusionReason: string | null;
  isUpset: boolean;
  matchResult: "win" | "loss";
}

export interface MprMatchEvaluation {
  validation: { counted: boolean; exclusionReason: string | null; isUpset: boolean };
  side1Rating: number | null;
  side2Rating: number | null;
  outcomes: MprPlayerMatchOutcome[];
}

/**
 * Evaluasi satu pertandingan terkonfirmasi: validasi, persentase game, rating
 * performa tiap pemain, dan bobot keandalan lawan. Kedua pemain satu tim ganda
 * mendapat rating performa yang sama.
 */
export function evaluateMatchForMpr(input: MprMatchInput): MprMatchEvaluation {
  const calc = calculateMatchRatings({
    side1: {
      players: input.side1.players.map((player) => ({
        userId: player.userId,
        rating: player.rating,
        validMatches: player.validMatches,
      })),
      games: input.side1.games,
    },
    side2: {
      players: input.side2.players.map((player) => ({
        userId: player.userId,
        rating: player.rating,
        validMatches: player.validMatches,
      })),
      games: input.side2.games,
    },
    winnerSide: input.winnerSide,
    isWalkover: input.isWalkover,
    isRetired: input.isRetired,
    isCancelled: input.isCancelled,
  });

  const buildOutcomes = (
    players: MprMatchPlayer[],
    side: typeof calc.side1,
    won: boolean
  ): MprPlayerMatchOutcome[] =>
    players.map((player) => ({
      userId: player.userId,
      ratingBefore: mprClampRating(player.rating),
      performanceRating: side.performanceRating,
      gamePercentage: side.gamePercentage,
      opponentRating: side.opponentRating,
      opponentWeight: side.opponentWeight,
      counted: calc.validation.counted,
      exclusionReason: calc.validation.exclusionReason,
      isUpset: calc.validation.isUpset,
      matchResult: won ? "win" : "loss",
    }));

  return {
    validation: calc.validation,
    side1Rating: calc.side1Rating,
    side2Rating: calc.side2Rating,
    outcomes: [
      ...buildOutcomes(input.side1.players, calc.side1, input.winnerSide === 1),
      ...buildOutcomes(input.side2.players, calc.side2, input.winnerSide === 2),
    ],
  };
}

// ---------------------------------------------------------------------------
// Rekalculasi MPR pemain dari riwayat
// ---------------------------------------------------------------------------

export interface MprHistoryRecord {
  matchDate: string | number | Date;
  performanceRating: number | null;
  opponentWeight?: number | null;
  /** Baris lama tanpa kolom ini dianggap dihitung. */
  counted?: boolean;
}

/**
 * Hitung ulang MPR pemain dari riwayat laganya. Hanya baris `counted` dengan
 * rating performa yang dipakai; jendela 30 laga / 12 bulan dan jangkar
 * kalibrasi ditangani mpr-core.
 */
export function recalculateFromHistory(
  initialRating: number | null | undefined,
  history: MprHistoryRecord[],
  now: string | number | Date = Date.now()
) {
  const matches = (history ?? [])
    .filter((row) => row.counted !== false && row.performanceRating !== null)
    .map((row) => ({
      matchDate: row.matchDate,
      performanceRating: row.performanceRating as number,
      opponentWeight: row.opponentWeight ?? null,
    }));

  return recalculatePlayerMpr({
    initialRating: initialRating ?? MPR_DEFAULT_INITIAL_RATING,
    matches,
    now,
  });
}
