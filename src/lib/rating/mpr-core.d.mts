export type MprReliabilityStatus = "ESTIMATED" | "PROVISIONAL" | "RELIABLE";

export type MprExclusionReason =
  | "walkover"
  | "retired"
  | "cancelled"
  | "invalid_score"
  | "min_games"
  | "rating_gap";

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

export interface MprReliabilityDefinition {
  key: string;
  status: MprReliabilityStatus;
  label: string;
  minValidMatches: number;
  maxValidMatches: number | null;
  description: string;
}

export interface MprMatchPlayerInput {
  userId: string;
  rating?: number | null;
  validMatches?: number | null;
}

export interface MprPlayerMatchRecord {
  matchDate: string | number | Date;
  performanceRating: number;
  opponentWeight?: number | null;
}

export interface MprRecalculationResult {
  rating: number;
  validMatches: number;
  anchorWeight: number;
  weightedAverage: number | null;
  reliability: MprReliabilityStatus;
}

export interface MprMatchValidation {
  counted: boolean;
  exclusionReason: MprExclusionReason | null;
  isUpset: boolean;
}

export interface MprSideResult {
  gamePercentage: number | null;
  gamesWon: number | null;
  opponentRating: number | null;
  opponentWeight: number | null;
  performanceRating: number | null;
}

export interface MprMatchRatings {
  side1Rating: number | null;
  side2Rating: number | null;
  side1Players: Array<{ userId: string; rating: number; validMatches: number }>;
  side2Players: Array<{ userId: string; rating: number; validMatches: number }>;
  totalGames: number | null;
  validation: MprMatchValidation;
  side1: MprSideResult;
  side2: MprSideResult;
}

export const MPR_MIN_RATING: number;
export const MPR_MAX_RATING: number;
export const MPR_DIFF_SCALE: number;
export const MPR_POINT_SWING: number;
export const MPR_WINDOW_MATCHES: number;
export const MPR_WINDOW_MONTHS: number;
export const MPR_WEIGHT_OLDEST: number;
export const MPR_WEIGHT_NEWEST: number;
export const MPR_RELIABLE_MATCHES: number;
export const MPR_CALIBRATION_MATCHES: number;
export const MPR_MIN_GAMES_VALID: number;
export const MPR_GAP_EXCLUSION: number;
export const MPR_ALGORITHM_VERSION: number;
export const MPR_DEFAULT_INITIAL_RATING: number;
export const MPR_STARTING_RATING: number;
export const MPR_DEFAULT_RATING: number;
export const MPR_INITIAL_RATINGS: Record<string, number>;
export const MPR_PLAYER_LEVELS: MprPlayerLevel[];
export const MPR_CATEGORIES: MprCategoryDefinition[];
export const MPR_RELIABILITIES: MprReliabilityDefinition[];
export const MPR_ANCHOR_WEIGHTS: Record<number, number>;
export const MPR_EXCLUSION_REASONS: Record<string, string>;

export function mprClampRating(value: unknown): number;
export function mprInitialRating(level: string | null | undefined): number;
export function mprCategory(rating: number | null | undefined): string;
export function mprCategoryOf(rating: number | null | undefined): MprCategoryDefinition;
export function mprCategoryLabel(rating: number | null | undefined): string;
export function mprCategoryDescription(rating: number | null | undefined): string;
export function mprReliability(
  validMatches: number | null | undefined
): MprReliabilityStatus;
export function mprReliabilityLabel(validMatches: number | null | undefined): string;
export function mprIsCalibrating(validMatches: number | null | undefined): boolean;
export function mprStartingRating(level: string | null | undefined): number;
export function mprCalibrationRemaining(validMatches: number | null | undefined): number;
export function mprReliabilityDescription(validMatches: number | null | undefined): string;
export function mprOpponentReliabilityWeight(
  opponentValidMatches: Array<number | null | undefined> | number | null | undefined
): number;
export function mprFormatRating(value: number | null | undefined): string;
export function normalizeMatchGames(input: unknown): {
  team1Games: number;
  team2Games: number;
} | null;
export function gamePercentage(
  gamesWon: number | null | undefined,
  totalGames: number | null | undefined
): number | null;
export function matchPerformanceRating(
  opponentSideRating: number | null | undefined,
  gamePct: number | null | undefined
): number | null;
export function validateMatchForMpr(input: {
  isWalkover?: boolean;
  isRetired?: boolean;
  isCancelled?: boolean;
  team1Games?: number | null;
  team2Games?: number | null;
  side1Rating?: number | null;
  side2Rating?: number | null;
  winnerSide?: 1 | 2 | null;
}): MprMatchValidation;
export function mprExclusionLabel(reason: string | null | undefined): string;
export function recencyWeightFor(index: number, count: number): number;
export function recalculatePlayerMpr(input: {
  initialRating?: number | null;
  matches?: MprPlayerMatchRecord[];
  now?: string | number | Date;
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
  playerA: { userId?: string; rating?: number | null; matchesPlayed?: number | null },
  playerB: { userId?: string; rating?: number | null; matchesPlayed?: number | null },
  winner?: "A" | "B"
): {
  playerA: { userId: string; oldRating: number; newRating: number; delta: number; expected: number };
  playerB: { userId: string; oldRating: number; newRating: number; delta: number; expected: number };
  winnerSide: 1 | 2;
};
