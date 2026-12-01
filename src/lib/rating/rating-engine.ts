/**
 * MPR — MatchPoin Rating engine (v4, Elo murni berbasis menang/kalah).
 * Thin typed wrapper around the shared mpr-core module so the Supabase app,
 * the admin simulation, and CLI scripts all use the same formula.
 *
 * Rumus:
 *   E_A = 1 / (1 + 10 ^ ((R_B - R_A) / 1000))
 *   Delta A = ROUND(130 × (S_A - E_A))
 *
 * Hanya menang/kalah yang memengaruhi MPR. Skor game tidak pernah dipakai.
 */

import {
  MPR_ALGORITHM_VERSION,
  MPR_CATEGORIES,
  MPR_DEFAULT_INITIAL_RATING,
  MPR_DEFAULT_RATING,
  MPR_DIFF_SCALE,
  MPR_ENGINE_CONFIG,
  MPR_EXCLUSION_REASONS,
  MPR_INITIAL_RATINGS,
  MPR_K_FACTOR,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_PLAYER_LEVELS,
  MPR_POINT_SWING,
  MPR_STARTING_RATING,
  calculateMatchRatings,
  calculateMprDoubles,
  calculateMprSingles,
  mprApplyDelta,
  mprCategory,
  mprCategoryDescription,
  mprCategoryLabel,
  mprCategoryOf,
  mprClampRating,
  mprExclusionLabel,
  mprExpectedScore,
  mprFormatRating,
  mprInitialRating,
  mprRatingDelta,
  mprStartingRating,
  recalculatePlayerMpr,
  validateMatchForMpr,
} from "./mpr-core.mjs";

export {
  MPR_ALGORITHM_VERSION,
  MPR_CATEGORIES,
  MPR_DEFAULT_INITIAL_RATING,
  MPR_DEFAULT_RATING,
  MPR_DIFF_SCALE,
  MPR_ENGINE_CONFIG,
  MPR_EXCLUSION_REASONS,
  MPR_INITIAL_RATINGS,
  MPR_K_FACTOR,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_PLAYER_LEVELS,
  MPR_POINT_SWING,
  MPR_STARTING_RATING,
  calculateMatchRatings,
  calculateMprDoubles,
  calculateMprSingles,
  mprApplyDelta,
  mprCategory,
  mprCategoryDescription,
  mprCategoryLabel,
  mprCategoryOf,
  mprClampRating,
  mprExclusionLabel,
  mprExpectedScore,
  mprFormatRating,
  mprInitialRating,
  mprRatingDelta,
  mprStartingRating,
  recalculatePlayerMpr,
  validateMatchForMpr,
};

export type MprCategory =
  | "Novice"
  | "Beginner"
  | "Intermediate"
  | "Upper Intermediate"
  | "Advanced";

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

/** Returns the MPR category label for a given rating value. */
export function getRatingCategory(rating: number): MprCategory {
  return mprCategoryLabel(rating) as MprCategory;
}

// ---------------------------------------------------------------------------
// Alasan perubahan rating (rating_history.change_reason, varchar(50))
// ---------------------------------------------------------------------------

const SHORT_EXCLUSION_REASONS: Record<string, string> = {
  walkover: "Walkover (WO) tidak dihitung.",
  retired: "Laga tidak selesai (retired).",
  cancelled: "Pertandingan dibatalkan.",
  invalid_score: "Skor tidak valid.",
  duplicate: "Hasil sudah dihitung.",
};

export function shortExclusionReason(reason: string | null | undefined): string {
  if (!reason) return "Tidak dihitung untuk MPR.";
  return SHORT_EXCLUSION_REASONS[reason] ?? mprExclusionLabel(reason).slice(0, 50);
}

/**
 * Penjelasan ringkas perubahan MPR (≤ 50 char), mis. "+65 (menang)".
 */
export function generateIndonesianRatingReason(params: {
  counted: boolean;
  exclusionReason?: string | null;
  ratingBefore: number;
  ratingAfter: number;
  matchResult?: "win" | "loss" | "draw";
}): string {
  if (!params.counted) {
    return shortExclusionReason(params.exclusionReason ?? null);
  }
  const delta = params.ratingAfter - params.ratingBefore;
  const sign = delta >= 0 ? `+${delta}` : `${delta}`;
  const result =
    params.matchResult === "loss" ? "kalah" : params.matchResult === "win" ? "menang" : "MPR";
  return `${sign} (${result})`.slice(0, 50);
}

// ---------------------------------------------------------------------------
// Evaluasi satu pertandingan
// ---------------------------------------------------------------------------

export interface MprMatchPlayer {
  userId: string;
  /** MPR pemain SEBELUM pertandingan ini dihitung. */
  rating: number;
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
  delta: number;
  ratingAfter: number;
  /** Rata-rata MPR tim lawan sebelum laga (null bila tidak dihitung). */
  opponentRating: number | null;
  counted: boolean;
  exclusionReason: string | null;
  matchResult: "win" | "loss";
}

export interface MprMatchEvaluation {
  validation: { counted: boolean; exclusionReason: string | null; isUpset: boolean };
  side1Rating: number | null;
  side2Rating: number | null;
  outcomes: MprPlayerMatchOutcome[];
}

/**
 * Evaluasi satu pertandingan terkonfirmasi: validasi, rata-rata tim, dan delta
 * Elo tiap pemain. Kedua pemain satu tim ganda mendapat delta yang sama.
 */
export function evaluateMatchForMpr(input: MprMatchInput): MprMatchEvaluation {
  const calc = calculateMatchRatings({
    side1: {
      players: input.side1.players.map((player) => ({
        userId: player.userId,
        rating: player.rating,
      })),
      games: input.side1.games,
    },
    side2: {
      players: input.side2.players.map((player) => ({
        userId: player.userId,
        rating: player.rating,
      })),
      games: input.side2.games,
    },
    winnerSide: input.winnerSide,
    isWalkover: input.isWalkover,
    isRetired: input.isRetired,
    isCancelled: input.isCancelled,
  });

  return {
    validation: calc.validation,
    side1Rating: calc.side1Rating,
    side2Rating: calc.side2Rating,
    outcomes: calc.outcomes.map((outcome) => ({
      userId: outcome.userId,
      ratingBefore: outcome.ratingBefore,
      delta: outcome.delta,
      ratingAfter: outcome.ratingAfter,
      opponentRating: outcome.opponentRating,
      counted: outcome.counted,
      exclusionReason: outcome.exclusionReason,
      matchResult: outcome.matchResult,
    })),
  };
}

// ---------------------------------------------------------------------------
// Rekalculasi MPR pemain dari riwayat
// ---------------------------------------------------------------------------

export interface MprHistoryRecord {
  matchDate: string | number | Date;
  /** Rata-rata MPR tim lawan saat laga dimainkan. */
  opponentRating: number;
  result: "win" | "loss";
  /** Baris lama tanpa kolom ini dianggap dihitung. */
  counted?: boolean;
}

/**
 * Hitung ulang MPR pemain secara kronologis dari riwayat laganya.
 * Hanya baris `counted` dengan rating lawan yang dipakai.
 */
export function recalculateFromHistory(
  initialRating: number | null | undefined,
  history: MprHistoryRecord[]
) {
  const matches = (history ?? [])
    .filter((row) => row.counted !== false && Number.isFinite(Number(row.opponentRating)))
    .map((row) => ({
      matchDate: row.matchDate,
      opponentRating: Number(row.opponentRating),
      result: row.result,
    }));

  return recalculatePlayerMpr({
    initialRating: initialRating ?? MPR_DEFAULT_INITIAL_RATING,
    matches,
  });
}
