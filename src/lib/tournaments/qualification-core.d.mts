export interface QualificationEntry {
  entryId: string;
  userId: string;
  rating?: number | string | null;
}

export interface QualificationMatch {
  id?: string;
  metadata?: unknown;
  match_results?: unknown;
  match_participants?: unknown;
}

export interface QualificationStanding {
  entryId: string;
  played: number;
  wins: number;
  losses: number;
  gamesFor: number;
  gamesAgainst: number;
  gameDiff: number;
  rating: number | null;
  rank: number;
}

export type QualificationClass = "beginner" | "intermediate" | "advanced";

export const QUALIFICATION_SLOTS: number;

export function qualificationClassOfRating(
  rating: number | string | null | undefined
): QualificationClass;

export function selectQualificationSlots(
  rows:
    | Array<{ entryId: string; rating?: number | string | null }>
    | null
    | undefined,
  options?: { slots?: number }
): Set<string>;

export function buildQualificationStandings(input: {
  category: string;
  doubles: boolean;
  entries: QualificationEntry[] | null | undefined;
  matches: QualificationMatch[] | null | undefined;
  ratings?:
    | Map<string, number | string | null>
    | Record<string, number | string | null>
    | null;
}): QualificationStanding[];