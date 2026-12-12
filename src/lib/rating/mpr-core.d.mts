export type MprExclusionReason =
  | "walkover"
  | "retired"
  | "cancelled"
  | "invalid_score"
  | "duplicate";

export interface MprCategoryDefinition {
  key: string;
  label: string;
  minRating: number;
  maxRating: number;
  rangeLabel: string;
  description: string;
}

export interface MprPlayerLevel {
  key: string;
  label: string;
  labelId: string;
  initialRating: number;
  description: string;
}

export interface MprMatchPlayerInput {
  userId: string;
  rating?: number | null;
}

export interface MprPlayerMatchRecord {
  matchDate: string | number | Date;
  opponentRating: number;
  result?: "win" | "loss";
  score?: 0 | 1;
}

export interface MprRecalculationResult {
  rating: number;
  validMatches: number;
  lastDelta: number;
}

export interface MprMatchValidation {
  counted: boolean;
  exclusionReason: MprExclusionReason | null;
  isUpset: boolean;
}

export interface MprSideResult {
  teamRating: number | null;
  expected: number | null;
  delta: number;
}

export interface MprPlayerOutcome {
  userId: string;
  ratingBefore: number;
  delta: number;
  ratingAfter: number;
  opponentRating: number | null;
  counted: boolean;
  exclusionReason: MprExclusionReason | null;
  matchResult: "win" | "loss";
}

export interface MprMatchRatings {
  side1Rating: number | null;
  side2Rating: number | null;
  side1Players: Array<{ userId: string; rating: number }>;
  side2Players: Array<{ userId: string; rating: number }>;
  totalGames: number | null;
  validation: MprMatchValidation;
  side1: MprSideResult;
  side2: MprSideResult;
  outcomes: MprPlayerOutcome[];
}

export interface MprSinglesResult {
  winnerSide: 1 | 2;
  matchK: number;
  team1Rating: number;
  team2Rating: number;
  playerA: {
    userId: string;
    oldRating: number;
    newRating: number;
    delta: number;
    expected: number;
  };
  playerB: {
    userId: string;
    oldRating: number;
    newRating: number;
    delta: number;
    expected: number;
  };
}

export interface MprDoublesResult {
  winnerSide: 1 | 2;
  matchK: number;
  team1Avg: number;
  team2Avg: number;
  team1Delta: number;
  team2Delta: number;
  expected1: number;
  team1Results: Array<{
    userId: string;
    oldRating: number;
    newRating: number;
    delta: number;
    teamRating: number;
  }>;
  team2Results: Array<{
    userId: string;
    oldRating: number;
    newRating: number;
    delta: number;
    teamRating: number;
  }>;
}

export const MPR_MIN_RATING: number;
export const MPR_MAX_RATING: number;
export const MPR_MIN: number;
export const MPR_MAX: number;
export const MPR_K_FACTOR: number;
export const MPR_DIFF_SCALE: number;
export const MPR_POINT_SWING: number;
export const MPR_ALGORITHM_VERSION: number;
export const MPR_ENGINE_CONFIG: {
  algorithmVersion: number;
  kFactor: number;
  diffScale: number;
  minRating: number;
  maxRating: number;
};
export const MPR_DEFAULT_INITIAL_RATING: number;
export const MPR_STARTING_RATING: number;
export const MPR_DEFAULT_RATING: number;
export const MPR_INITIAL_RATINGS: Record<string, number>;
export const MPR_PLAYER_LEVELS: MprPlayerLevel[];
export const MPR_CATEGORIES: MprCategoryDefinition[];
export const MPR_EXCLUSION_REASONS: Record<string, string>;

export function mprClampRating(value: unknown): number;
export function mprInitialRating(level: string | null | undefined): number;
export function mprStartingRating(level: string | null | undefined): number;
export function mprCategory(rating: number | null | undefined): string;
export function mprCategoryOf(rating: number | null | undefined): MprCategoryDefinition;
export function mprCategoryLabel(rating: number | null | undefined): string;
export function mprCategoryDescription(rating: number | null | undefined): string;
export function mprFormatRating(value: number | null | undefined): string;
export function mprExpectedScore(
  ratingA: number | null | undefined,
  ratingB: number | null | undefined
): number;
export function mprRatingDelta(
  ratingA: number | null | undefined,
  ratingB: number | null | undefined,
  scoreA: 0 | 1 | number
): number;
export function mprApplyDelta(
  rating: number | null | undefined,
  delta: number | null | undefined
): number;
export function validateMatchForMpr(input: {
  isWalkover?: boolean;
  isRetired?: boolean;
  isCancelled?: boolean;
  team1Games?: number | null;
  team2Games?: number | null;
  winnerSide?: 1 | 2 | null;
}): MprMatchValidation;
export function mprExclusionLabel(reason: string | null | undefined): string;
export function recalculatePlayerMpr(input: {
  initialRating?: number | null;
  matches?: MprPlayerMatchRecord[];
}): MprRecalculationResult;
export function calculateMatchRatings(input: {
  side1: { players: MprMatchPlayerInput[]; games?: number | null };
  side2: { players: MprMatchPlayerInput[]; games?: number | null };
  winnerSide: 1 | 2;
  isWalkover?: boolean;
  isRetired?: boolean;
  isCancelled?: boolean;
}): MprMatchRatings;
export function calculateMprSingles(
  playerA: { userId?: string; rating?: number | null },
  playerB: { userId?: string; rating?: number | null },
  winner?: "A" | "B"
): MprSinglesResult;
export function calculateMprDoubles(
  team1: Array<{ userId?: string; rating?: number | null }>,
  team2: Array<{ userId?: string; rating?: number | null }>,
  winnerSide?: 1 | 2
): MprDoublesResult;
