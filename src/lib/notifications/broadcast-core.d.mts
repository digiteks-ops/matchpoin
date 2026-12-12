export const BROADCAST_TYPE: string;
export const BROADCAST_FOOTER: string;
export const BROADCAST_MODES: readonly string[];
export const BROADCAST_MAX_MESSAGE_LENGTH: number;
export const MPR_MIN: number;
export const MPR_MAX: number;

export type BroadcastMode = "all" | "communities";

export interface BroadcastRatingRange {
  min: number | null;
  max: number | null;
}

export interface BroadcastRecipientInput {
  userId: string;
  name?: string | null;
  rating?: number | null;
  communityName?: string | null;
  eligible: boolean;
  reason?: string | null;
}

export interface BroadcastValidationInput {
  mode?: string | null;
  message?: string | null;
  communityIds?: unknown;
  ratingMin?: unknown;
  ratingMax?: unknown;
}

export interface BroadcastValidationResult {
  ok: boolean;
  errors: string[];
  mode: BroadcastMode;
  message: string;
  communityIds: string[];
  ratingRange: BroadcastRatingRange;
}

export function normalizeBroadcastMode(value: unknown): BroadcastMode;
export function parseRatingRange(min: unknown, max: unknown): BroadcastRatingRange;
export function isWithinRatingRange(rating: unknown, range: BroadcastRatingRange | null | undefined): boolean;
export function dedupeRecipients<T extends { userId: string }>(recipients: T[]): T[];
export function filterRecipientsByRating<T extends BroadcastRecipientInput>(
  recipients: T[],
  range: BroadcastRatingRange | null | undefined
): T[];
export function renderBroadcastTemplate(
  template: string,
  values?: { name?: string | null; communityName?: string | null; siteUrl?: string | null }
): string;
export function buildBroadcastBody(template: string): string;
export function validateBroadcastInput(input: BroadcastValidationInput | null | undefined): BroadcastValidationResult;
export function summarizeRecipients(recipients: BroadcastRecipientInput[]): {
  eligibleCount: number;
  skippedCount: number;
};
