// Klasemen kualifikasi Liga Tennis Season 1 Makassar.
//
// Sumber data: pertandingan yang dicatat Host Komunitas (`matches.community_id`
// tidak null) dan hasilnya sudah dikonfirmasi. Hanya peserta yang terdaftar di
// kategori tersebut yang dihitung. Satu entri tunggal = 1 pemain; ganda = 2
// pemain yang terdaftar pada entry yang sama.
//
// Peringkat: MatchPoin Rating (MPR) tertinggi. Kemenangan, selisih game, dan
// game dimenangkan hanya menjadi penentu bila MPR sama. Main Event diikuti 8
// besar Beginner + 8 besar Intermediate setiap kategori (Advanced tampil sebagai
// informasi, tanpa slot).

import { ratingTierOf } from "../rating/rating-tier-core.mjs";

/** Jumlah slot Main Event per kelas pada setiap kategori. */
export const QUALIFICATION_SLOTS = 8;

/**
 * Kelas kualifikasi dari MPR. Novice + Beginner menjadi kelas Beginner,
 * Intermediate + Upper Intermediate menjadi kelas Intermediate, Advanced
 * menjadi kelas Advanced, supaya filter tetap punya tiga pilihan.
 */
export function qualificationClassOfRating(rating) {
  const tier = ratingTierOf(rating);
  if (tier === "novice" || tier === "beginner") return "beginner";
  if (tier === "intermediate" || tier === "upper-intermediate") return "intermediate";
  return "advanced";
}

/**
 * Pilih entry yang lolos Main Event: 8 besar Beginner + 8 besar Intermediate.
 * `rows` harus sudah urut peringkat untuk SATU kategori. Advanced tidak
 * memperebutkan slot.
 *
 * @param {Array<{ entryId: string, rating?: number | null }> | null | undefined} rows
 * @param {{ slots?: number }} [options]
 * @returns {Set<string>}
 */
export function selectQualificationSlots(rows, { slots = QUALIFICATION_SLOTS } = {}) {
  const byClass = new Map([
    ["beginner", []],
    ["intermediate", []],
  ]);

  for (const row of rows ?? []) {
    if (!row) continue;
    const klass = qualificationClassOfRating(row.rating);
    const list = byClass.get(klass);
    if (list) list.push(row);
  }

  const qualified = new Set();
  for (const list of byClass.values()) {
    for (const row of list.slice(0, slots)) {
      if (typeof row.entryId === "string" && row.entryId) qualified.add(row.entryId);
    }
  }
  return qualified;
}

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
 *   entries: Array<{ entryId: string, userId: string, rating?: number | string | null }>,
 *   matches: Array<Record<string, unknown>>,
 *   ratings?: Map<string, number | string | null> | Record<string, number | string | null>,
 * }} input
 * @returns {Array<{
 *   entryId: string,
 *   played: number,
 *   wins: number,
 *   losses: number,
 *   gamesFor: number,
 *   gamesAgainst: number,
 *   gameDiff: number,
 *   rating: number | null,
 *   rank: number,
 * }>}
 */
export function buildQualificationStandings({
  category,
  doubles,
  entries,
  matches,
  ratings = null,
}) {
  const entryByUser = new Map();
  const ratingsByEntry = new Map();

  const ratingOf = (value) => {
    if (value === null || value === undefined || value === "") return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : null;
  };

  const ratingFromMap = (userId) => {
    if (!ratings) return null;
    if (ratings instanceof Map) return ratingOf(ratings.get(userId));
    if (typeof ratings === "object") return ratingOf(ratings[userId]);
    return null;
  };

  for (const entry of entries ?? []) {
    if (!entry || typeof entry.userId !== "string" || !entry.userId) continue;
    if (typeof entry.entryId !== "string" || !entry.entryId) continue;
    entryByUser.set(entry.userId, entry.entryId);

    // MPR tim: single memakai MPR pemain, ganda memakai rata-rata kedua pemain.
    const rating = ratingOf(entry.rating) ?? ratingFromMap(entry.userId);
    if (rating === null) continue;
    const list = ratingsByEntry.get(entry.entryId) ?? [];
    list.push(rating);
    ratingsByEntry.set(entry.entryId, list);
  }

  const ratingForEntry = (entryId) => {
    const list = ratingsByEntry.get(entryId);
    if (!list || list.length === 0) return null;
    return list.reduce((total, value) => total + value, 0) / list.length;
  };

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
    .map((row) => ({
      ...row,
      gameDiff: row.gamesFor - row.gamesAgainst,
      rating: ratingForEntry(row.entryId),
    }))
    .sort((a, b) => {
      // Rating menentukan peringkat. Nilai kosong ditaruh paling bawah.
      const ratingA = a.rating === null ? Number.NEGATIVE_INFINITY : a.rating;
      const ratingB = b.rating === null ? Number.NEGATIVE_INFINITY : b.rating;
      return (
        ratingB - ratingA ||
        b.wins - a.wins ||
        b.gameDiff - a.gameDiff ||
        b.gamesFor - a.gamesFor ||
        b.played - a.played ||
        a.entryId.localeCompare(b.entryId)
      );
    })
    .map((row, index) => ({ ...row, rank: index + 1 }));
}