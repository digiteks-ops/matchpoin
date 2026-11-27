// Klasemen kualifikasi Liga Tennis Season 1 Makassar.
//
// Sumber data: pertandingan yang dicatat Host Komunitas (`matches.community_id`
// tidak null) dan hasilnya sudah dikonfirmasi. Hanya peserta yang terdaftar di
// kategori tersebut yang dihitung. Satu entri tunggal = 1 pemain; ganda = 2
// pemain yang terdaftar pada entry yang sama.
//
// Peringkat: kemenangan, lalu selisih game, lalu game dimenangkan, lalu jumlah
// pertandingan. Delapan besar setiap kategori lolos ke Main Event (dihitung di
// UI dari `rank`).

function asArray(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function matchMetadata(match) {
  const metadata = match && match.metadata;
  return metadata && typeof metadata === "object" && !Array.isArray(metadata) ? metadata : {};
}

function confirmedResult(match) {
  return asArray(match && match.match_results).find(
    (result) => result && result.status === "confirmed"
  );
}

function teamPlayers(participants, team) {
  return participants
    .filter((participant) => participant && participant.team === team && !participant.left_at)
    .map((participant) => participant.user_id)
    .filter((userId) => typeof userId === "string" && userId.length > 0);
}

/**
 * @param {{
 *   category: string,
 *   doubles: boolean,
 *   entries: Array<{ entryId: string, userId: string }>,
 *   matches: Array<Record<string, unknown>>,
 * }} input
 * @returns {Array<{
 *   entryId: string,
 *   played: number,
 *   wins: number,
 *   losses: number,
 *   gamesFor: number,
 *   gamesAgainst: number,
 *   gameDiff: number,
 *   rank: number,
 * }>}
 */
export function buildQualificationStandings({ category, doubles, entries, matches }) {
  const entryByUser = new Map();
  for (const entry of entries ?? []) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) continue;
    if (typeof entry.entryId !== "string" || !entry.entryId) continue;
    entryByUser.set(entry.userId, entry.entryId);
  }

  const totals = new Map();
  const teamSize = doubles ? 2 : 1;

  for (const match of matches ?? []) {
    const metadata = matchMetadata(match);
    if (metadata.category && metadata.category !== category) continue;

    const result = confirmedResult(match);
    if (!result) continue;

    const participants = asArray(match.match_participants);

    for (const team of [1, 2]) {
      const players = teamPlayers(participants, team);
      if (players.length !== teamSize) continue;

      // Semua pemain pada tim harus terdaftar di kategori ini dan berbagi entry
      // yang sama. Tim ganda yang tidak sesuai pasangan terdaftar tidak dihitung.
      const entryIds = new Set();
      for (const userId of players) {
        const entryId = entryByUser.get(userId);
        if (!entryId) {
          entryIds.clear();
          break;
        }
        entryIds.add(entryId);
      }
      if (entryIds.size !== 1) continue;

      const [entryId] = entryIds;
      const gamesFor = Number(team === 1 ? result.team1_score : result.team2_score);
      const gamesAgainst = Number(team === 1 ? result.team2_score : result.team1_score);
      const won = Number(result.winner_team) === team;

      const total = totals.get(entryId) ?? {
        entryId,
        played: 0,
        wins: 0,
        losses: 0,
        gamesFor: 0,
        gamesAgainst: 0,
      };
      total.played += 1;
      total.wins += won ? 1 : 0;
      total.losses += won ? 0 : 1;
      total.gamesFor += Number.isFinite(gamesFor) ? gamesFor : 0;
      total.gamesAgainst += Number.isFinite(gamesAgainst) ? gamesAgainst : 0;
      totals.set(entryId, total);
    }
  }

  return Array.from(totals.values())
    .map((row) => ({ ...row, gameDiff: row.gamesFor - row.gamesAgainst }))
    .sort(
      (a, b) =>
        b.wins - a.wins ||
        b.gameDiff - a.gameDiff ||
        b.gamesFor - a.gamesFor ||
        b.played - a.played ||
        a.entryId.localeCompare(b.entryId)
    )
    .map((row, index) => ({ ...row, rank: index + 1 }));
}