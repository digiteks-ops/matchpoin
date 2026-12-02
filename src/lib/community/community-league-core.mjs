// Liga Komunitas: setiap komunitas punya liganya sendiri. Peringkat disusun
// dari pertandingan yang dicatat Host Komunitas untuk komunitas tersebut dan
// hasilnya sudah dikonfirmasi. Hanya hasil valid yang dihitung; WO/pending
// diabaikan karena match_results belum berstatus "confirmed".
//
// File ini murni (tanpa database) supaya aturan peringkat bisa diuji.

function asArray(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

function confirmedResult(match) {
  return asArray(match && match.match_results).find(
    (result) => result && result.status === "confirmed"
  );
}

function toNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/**
 * @param {{
 *   members: Array<{ user_id: string, full_name?: string | null, display_name?: string | null, rating?: number | string | null }>,
 *   matches: Array<Record<string, unknown>>,
 * }} input
 * @returns {{
 *   totalMatches: number,
 *   rows: Array<{
 *     userId: string,
 *     name: string,
 *     rating: number | null,
 *     played: number,
 *     wins: number,
 *     losses: number,
 *     gameDiff: number,
 *     rank: number,
 *   }>,
 * }}
 */
export function buildCommunityLeague({ members, matches }) {
  const stats = new Map();

  for (const member of members ?? []) {
    const userId = member && typeof member.user_id === "string" ? member.user_id : null;
    if (!userId) continue;
    stats.set(userId, {
      userId,
      name: member.display_name || member.full_name || "Pemain",
      rating: toNumber(member.rating),
      played: 0,
      wins: 0,
      losses: 0,
      gamesFor: 0,
      gamesAgainst: 0,
    });
  }

  let totalMatches = 0;

  for (const match of matches ?? []) {
    const result = confirmedResult(match);
    if (!result) continue;
    totalMatches += 1;

    const participants = asArray(match.match_participants);
    const winnerTeam = toNumber(result.winner_team);
    const team1Score = toNumber(result.team1_score) ?? 0;
    const team2Score = toNumber(result.team2_score) ?? 0;

    for (const participant of participants) {
      if (!participant || participant.left_at) continue;
      const userId = participant.user_id;
      const row = stats.get(userId);
      // Pemain di luar komunitas (mis. tamu) tidak masuk Liga Komunitas.
      if (!row) continue;

      const team = toNumber(participant.team);
      if (team !== 1 && team !== 2) continue;

      const gamesFor = team === 1 ? team1Score : team2Score;
      const gamesAgainst = team === 1 ? team2Score : team1Score;
      const won = winnerTeam === team;

      row.played += 1;
      row.wins += won ? 1 : 0;
      row.losses += won ? 0 : 1;
      row.gamesFor += gamesFor;
      row.gamesAgainst += gamesAgainst;
    }
  }

  const rows = Array.from(stats.values())
    .map((row) => ({
      userId: row.userId,
      name: row.name,
      rating: row.rating,
      played: row.played,
      wins: row.wins,
      losses: row.losses,
      gameDiff: row.gamesFor - row.gamesAgainst,
    }))
    .sort((a, b) => {
      // MPR menentukan peringkat; pemain tanpa rating ditaruh paling bawah.
      const ratingA = a.rating === null ? Number.NEGATIVE_INFINITY : a.rating;
      const ratingB = b.rating === null ? Number.NEGATIVE_INFINITY : b.rating;
      return (
        ratingB - ratingA ||
        b.wins - a.wins ||
        b.gameDiff - a.gameDiff ||
        b.played - a.played ||
        a.name.localeCompare(b.name)
      );
    })
    .map((row, index) => ({ ...row, rank: index + 1 }));

  return { totalMatches, rows };
}
