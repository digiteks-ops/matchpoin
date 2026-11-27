export interface QualificationEntry {
  entryId: string;
  userId: string;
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
  rank: number;
}

export function buildQualificationStandings(input: {
  category: string;
  doubles: boolean;
  entries: QualificationEntry[] | null | undefined;
  matches: QualificationMatch[] | null | undefined;
}): QualificationStanding[];