import type { HostRole, MatchGender, MatchKind, MatchRepeat } from "@/lib/matches/constants";

export const MATCH_KINDS: MatchKind[];
export const MATCH_GENDERS: MatchGender[];
export const HOST_ROLES: HostRole[];

export function logicalPlayersForKind(kind: MatchKind): number;
export function defaultOpenSlotsForKind(kind: MatchKind, hostRole: HostRole): number;

export class HostMatchError extends Error {}

export interface NormalizedRepeat {
  weekly: boolean;
  daysOfWeek: number[];
  occurrences: number;
}

export interface HostMatchOptions {
  matchKind: MatchKind;
  gender: MatchGender;
  hostRole: HostRole;
  minRating: number | null;
  maxRating: number | null;
  openSlots: number;
  isPrivate: boolean;
  matchFinder: boolean;
  repeat: NormalizedRepeat;
}

export function normalizeDaysOfWeek(value: unknown): number[];
export function validateHostMatchOptions(input: unknown): HostMatchOptions;
export function normalizeRepeatOptions(value: unknown): NormalizedRepeat;
export function buildMatchDates(startDate: string, repeat: MatchRepeat | NormalizedRepeat): string[];
export function matchesGender(gender: string | null | undefined, playerGender: string | null | undefined): boolean;

export interface MatchFinderCandidate {
  userId: string;
  displayName: string;
  rating: number;
  gender: string | null;
}

export function pickMatchFinderCandidates(
  players: unknown[],
  options: {
    minRating?: number | null;
    maxRating?: number | null;
    excludeUserIds?: string[];
    limit?: number;
    gender?: string;
  }
): MatchFinderCandidate[];
