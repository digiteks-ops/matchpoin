export interface QualificationMatch {
  id?: string;
  metadata?: unknown;
  match_results?: unknown;
  match_participants?: unknown;
}

export interface QualificationStanding {
  entryId: string;
  userIds: string[];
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

export function buildGlobalStandings(input: {
  category: string;
  doubles: boolean;
  matches: QualificationMatch[] | null | undefined;
  ratings?:
    | Map<string, number | string | null>
    | Record<string, number | string | null>
    | null;
}): QualificationStanding[];
