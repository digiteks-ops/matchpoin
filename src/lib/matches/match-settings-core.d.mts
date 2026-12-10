export const EDITABLE_MATCH_STATUSES: string[];
export const MATCH_TITLE_MIN: number;
export const MATCH_TITLE_MAX: number;
export const MATCH_MIN_DURATION_MINUTES: number;
export const MATCH_MAX_DURATION_MINUTES: number;

export class MatchSettingsError extends Error {}

export function isEditableMatchStatus(status: string | null | undefined): boolean;

export interface SettingsRatingRange {
  min: number;
  max: number;
}

export function normalizeSettingsRatingRange(
  minRating?: number | string | null,
  maxRating?: number | string | null
): SettingsRatingRange;

export interface SettingsSchedule {
  matchDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export function normalizeSettingsSchedule(input: {
  matchDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  now?: Date;
}): SettingsSchedule;

export interface SettingsCapacity {
  capacity: number;
  openSlots: number;
}

export function resolveSettingsCapacity(input: {
  requestedOpenSlots?: number | string | null;
  /** Baris yang sudah menempati slot: host, terkonfirmasi, dan undangan. */
  reservedRowCount?: number | null;
  hostRowCount?: number | null;
  minimumPlayers?: number | null;
  logicalPlayers?: number | null;
}): SettingsCapacity;