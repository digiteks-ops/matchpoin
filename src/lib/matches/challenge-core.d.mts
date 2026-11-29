export const MAX_ACTIVE_CHALLENGES: number;
export const SAME_PAIR_WINDOW_DAYS: number;
export const SAME_PAIR_MAX_MATCHES: number;
export const RATING_JUMP_ALERT: number;

export function isActiveChallengeStatus(status: string | null | undefined): boolean;
export function isTerminalMatchStatus(status: string | null | undefined): boolean;

export function matchStartInstant(
  matchDate: string | null | undefined,
  startTime: string | null | undefined
): Date | null;
export function isChallengeExpired(
  matchDate: string | null | undefined,
  startTime: string | null | undefined,
  now?: Date
): boolean;

export interface ChallengeRespondInput {
  status?: string | null;
  isChallenge?: boolean | null;
  isInvitee?: boolean;
  participantStatus?: string | null;
  matchDate?: string | null;
  startTime?: string | null;
  now?: Date;
}
export interface ChallengeRespondResult {
  allowed: boolean;
  reason: string | null;
  message: string | null;
}
export function canRespondToChallenge(input: ChallengeRespondInput): ChallengeRespondResult;

export function normalizeRatingRange(
  minRating?: number | string | null,
  maxRating?: number | string | null
): { min: number; max: number };
export function isWithinRatingRange(
  rating: number | null | undefined,
  minRating?: number | string | null,
  maxRating?: number | string | null
): boolean;
export function ratingRangeLabel(
  minRating?: number | string | null,
  maxRating?: number | string | null
): string;

export function exceedsPairLimit(
  recentMatches: Array<{ opponentId?: string; playedAt?: string | Date }> | null | undefined,
  now?: Date
): boolean;

export const CHALLENGE_STATUS_LABELS: Record<string, string>;
export function challengeStatusLabel(status: string | null | undefined): string;
