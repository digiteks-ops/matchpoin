// Pure community ranking used by /api/leaderboard. Keeping it here makes the
// ordering rules testable without a database connection.

/**
 * @param {Array<{ id: string, name: string, city?: string | null, logoUrl?: string | null }>} communities
 * @param {Array<{ community_id: string, user_id: string }>} members
 * @param {Array<{ user_id: string, valid_match_count?: number | string | null }>} players
 */
export function buildCommunityRankings(communities, members, players) {
  const validMatches = new Map();
  for (const player of players) {
    const playerMatches = Number(player.valid_match_count);
    validMatches.set(player.user_id, Number.isFinite(playerMatches) ? playerMatches : 0);
  }

  const entries = new Map();
  for (const community of communities) {
    if (!community?.id) continue;
    entries.set(community.id, {
      id: community.id,
      name: community.name || "Komunitas",
      city: community.city || null,
      logoUrl: community.logoUrl || null,
      memberCount: 0,
      totalValidMatches: 0,
    });
  }

  for (const member of members) {
    const entry = entries.get(member.community_id);
    if (!entry) continue;
    entry.memberCount += 1;
    entry.totalValidMatches += validMatches.get(member.user_id) ?? 0;
  }

  // Peringkat komunitas ditentukan oleh total pertandingan valid anggota
  // (kolom yang tampil di UI), lalu jumlah anggota, lalu nama.
  return [...entries.values()]
    .filter((entry) => entry.memberCount > 0)
    .sort(
      (a, b) =>
        b.totalValidMatches - a.totalValidMatches ||
        b.memberCount - a.memberCount ||
        a.name.localeCompare(b.name)
    );
}
