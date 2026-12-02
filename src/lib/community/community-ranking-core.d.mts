export interface CommunityRankingInput {
  id: string;
  name: string;
  city?: string | null;
  logoUrl?: string | null;
}

export interface CommunityMemberInput {
  community_id: string;
  user_id: string;
}

export interface CommunityPlayerInput {
  user_id: string;
  current_rating?: number | string | null;
  valid_match_count?: number | string | null;
}

export interface CommunityRanking {
  id: string;
  name: string;
  city: string | null;
  logoUrl: string | null;
  memberCount: number;
  totalValidMatches: number;
}

export function buildCommunityRankings(
  communities: CommunityRankingInput[],
  members: CommunityMemberInput[],
  players: CommunityPlayerInput[]
): CommunityRanking[];