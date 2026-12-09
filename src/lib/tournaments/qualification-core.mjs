// Klasemen Turnamen Tennis Season 1 Makassar.
//
// Sumber data: SEMUA pertandingan yang hasilnya sudah dikonfirmasi, baik yang
// dicatat Host Komunitas maupun yang dibuat pemain biasa. Tidak ada pendaftaran
// khusus: setiap pemain yang punya hasil pertandingan pada kategori tersebut
// langsung masuk klasemen.
//
// Satu entri tunggal = 1 pemain. Ganda = pasangan pada satu tim di satu
// pertandingan (dua pemain yang bermain bersama). Peringkat: MatchPoin Rating
// (MPR) tertinggi; kemenangan, selisih game, dan game dimenangkan hanya menjadi
// penentu bila MPR sama. Main Event diikuti 8 besar Beginner + 8 besar
// Intermediate setiap kategori (Advanced tampil sebagai informasi, tanpa slot).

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

/** Kunci entri: pemain tunggal, atau pasangan ganda yang urutannya dinormalisasi. */
function entryKeyOf(userIds) {
  if (userIds.length === 1) return userIds[0];
  return [...userIds].sort().join(":");
}

/**
 * Klasemen global satu kategori dari semua pertandingan terkonfirmasi.
 *
 * @param {{
 *   category: string,
 *   doubles: boolean,
 *   matches: Array<Record<string, unknown>>,
 *   ratings?: Map<string, number | string | null> | Record<string, number | string | null>,
 * }} input
 * @returns {Array<{
 *   entryId: string,
 *   userIds: string[],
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
export function buildGlobalStandings({ category, doubles, matches, ratings = null }) {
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

  const totals = new Map();
  const teamSize = doubles ? 2 : 1;

  for (const match of matches ?? []) {
    const metadata = matchMetadata(match);
    // Klasemen global tetap per kategori: pertandingan kategori lain dilewati.
    if (metadata.category !== category) continue;

    const result = confirmedResult(match);
    if (!result) continue;

    const participants = asArray(match.match_participants);

    for (const team of [1, 2]) {
      const players = teamPlayers(participants, team);
      if (players.length !== teamSize) continue;

      const entryId = entryKeyOf(players);
      const gamesFor = Number(team === 1 ? result.team1_score : result.team2_score);
      const gamesAgainst = Number(team === 1 ? result.team2_score : result.team1_score);
      const won = Number(result.winner_team) === team;

      const total = totals.get(entryId) ?? {
        entryId,
        userIds: [...players].sort(),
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
    .map((row) => {
      // MPR entri: tunggal memakai MPR pemain, ganda rata-rata kedua pemain.
      const values = row.userIds
        .map((userId) => ratingFromMap(userId))
        .filter((value) => value !== null);
      const rating = values.length === 0
        ? null
        : values.reduce((total, value) => total + value, 0) / values.length;
      return {
        ...row,
        gameDiff: row.gamesFor - row.gamesAgainst,
        rating: rating !== null && Number.isFinite(rating) ? rating : null,
      };
    })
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
