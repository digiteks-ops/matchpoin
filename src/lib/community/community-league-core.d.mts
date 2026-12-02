export interface CommunityLeagueMemberInput {
  user_id: string;
  full_name?: string | null;
  display_name?: string | null;
  rating?: number | string | null;
}

export interface CommunityLeagueRow {
  userId: string;
  name: string;
  rating: number | null;
  played: number;
  wins: number;
  losses: number;
  gameDiff: number;
  rank: number;
}

export interface CommunityLeague {
  totalMatches: number;
  rows: CommunityLeagueRow[];
}

export function buildCommunityLeague(input: {
  members: CommunityLeagueMemberInput[];
  matches: Array<Record<string, unknown>>;
}): CommunityLeague;