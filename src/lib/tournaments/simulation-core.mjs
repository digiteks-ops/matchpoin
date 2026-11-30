// Deterministic MPR v3 simulation shared by the admin page and the CLI.
// Players are paired against each other in a Swiss-style league; every rating
// change uses the same MPR formula as production matches (persentase game,
// jendela 30 laga / 12 bulan, jangkar kalibrasi).

import {
  MPR_DEFAULT_RATING,
  MPR_DIFF_SCALE,
  calculateMatchRatings,
  mprCategoryLabel,
  recalculatePlayerMpr,
} from "../rating/mpr-core.mjs";

export const SIMULATION_START_RATING = MPR_DEFAULT_RATING;
export const SIMULATION_QUALIFIERS = 8;
export const SIMULATION_ROUNDS = 7;
/** Format skor simulasi: Race to 6. */
const SIMULATION_RACE_TO = 6;

const PLAYER_NAMES = [
  "Andi Pratama",
  "Budi Santoso",
  "Cakra Wijaya",
  "Dedi Kurnia",
  "Eko Saputra",
  "Fajar Ramadhan",
  "Gilang Permana",
  "Hadi Susanto",
  "Irfan Maulana",
  "Joko Prasetyo",
  "Kiki Ardiansyah",
  "Lukman Hakim",
  "Maman Sulaeman",
  "Nanda Putra",
  "Omar Fauzi",
  "Pandu Wibowo",
  "Qori Hidayat",
  "Rizky Aditya",
  "Surya Gunawan",
  "Teguh Prakoso",
  "Umar Faruq",
  "Vino Setiawan",
  "Wahyu Nugroho",
  "Yoga Pratama",
];

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function hashSeed(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function pairKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function createPlayer(name, index) {
  return {
    id: `sim-${index + 1}`,
    name,
    startRating: SIMULATION_START_RATING,
    rating: SIMULATION_START_RATING,
    matchesPlayed: 0,
    validMatches: 0,
    wins: 0,
    losses: 0,
    matches: [],
    /** Riwayat MPR_laga untuk rekalculasi berbobot (jendela 30 laga/12 bulan). */
    history: [],
  };
}

/**
 * Tanggal sintetis per ronde supaya jendela 12 bulan selalu terpenuhi.
 * Ronde 1 = 7 hari sebelum "now" simulasi, dst.
 */
const SIMULATION_NOW = Date.UTC(2027, 0, 31);
function simulationMatchDate(round) {
  return SIMULATION_NOW - (SIMULATION_ROUNDS - round + 1) * 24 * 60 * 60 * 1000;
}

// Swiss/Monrad pairing: sort by rating, then find a perfect matching that
// avoids rematches.
function pairRound(players, played) {
  const order = [...players].sort(
    (a, b) =>
      b.rating - a.rating ||
      b.wins - a.wins ||
      a.name.localeCompare(b.name)
  );

  const failed = new Set();

  function matchRemaining(remaining, pairs) {
    if (remaining.length === 0) return pairs;
    const key = remaining.map((player) => player.id).join(",");
    if (failed.has(key)) return null;

    const first = remaining[0];
    for (let index = 1; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      if (played.has(pairKey(first.id, candidate.id))) continue;

      const next = remaining.slice(1);
      next.splice(index - 1, 1);
      const result = matchRemaining(next, [...pairs, [first, candidate]]);
      if (result) return result;
    }

    failed.add(key);
    return null;
  }

  const perfect = matchRemaining(order, []);
  if (perfect) return perfect;

  const used = new Set();
  const pairs = [];
  for (let index = 0; index < order.length; index += 1) {
    const first = order[index];
    if (used.has(first.id)) continue;
    const candidate = order
      .slice(index + 1)
      .find((player) => !used.has(player.id) && !played.has(pairKey(first.id, player.id)));
    if (!candidate) continue;
    used.add(first.id);
    used.add(candidate.id);
    pairs.push([first, candidate]);
  }
  return pairs;
}

function applyMatch(first, second, round, played) {
  played.add(pairKey(first.id, second.id));

  // Peluang menang logistik dari selisih MPR (skala 4000), lalu skor Race to 6
  // disimulasikan: pemenang selalu mencapai 6 game, lawan 0–5 game.
  const expectedFirst =
    1 / (1 + Math.pow(10, (second.rating - first.rating) / MPR_DIFF_SCALE));
  const random = seededRandom(hashSeed(`${round}:${first.id}:${second.id}`));
  const firstWins = random() < expectedFirst;
  const loserGames = Math.min(SIMULATION_RACE_TO - 1, Math.floor(random() * 5));

  const gamesFirst = firstWins ? SIMULATION_RACE_TO : loserGames;
  const gamesSecond = firstWins ? loserGames : SIMULATION_RACE_TO;

  const ratingBeforeFirst = first.rating;
  const ratingBeforeSecond = second.rating;

  const calc = calculateMatchRatings({
    side1: {
      players: [
        { userId: first.id, rating: first.rating, validMatches: first.validMatches },
      ],
      games: gamesFirst,
    },
    side2: {
      players: [
        { userId: second.id, rating: second.rating, validMatches: second.validMatches },
      ],
      games: gamesSecond,
    },
    winnerSide: firstWins ? 1 : 2,
  });

  const matchDate = simulationMatchDate(round);

  const applyTo = (player, side, opponent) => {
    if (calc.validation.counted && side.performanceRating !== null) {
      player.history.push({
        matchDate,
        performanceRating: side.performanceRating,
        opponentWeight: side.opponentWeight,
      });
    }
    const recalc = recalculatePlayerMpr({
      initialRating: SIMULATION_START_RATING,
      matches: player.history,
      now: SIMULATION_NOW,
    });
    player.rating = recalc.rating;
    player.validMatches = recalc.validMatches;

    player.matches.push({
      id: `${round}-${player.id}-${opponent.id}`,
      round,
      opponent: opponent.name,
      opponentRatingBefore: opponent === first ? ratingBeforeFirst : ratingBeforeSecond,
      result: side === calc.side1 ? (firstWins ? "win" : "loss") : firstWins ? "loss" : "win",
      score: `${gamesFirst}–${gamesSecond}`,
      gamePercentage: side.gamePercentage === null ? null : round3(side.gamePercentage),
      performanceRating: side.performanceRating,
      counted: calc.validation.counted,
      exclusionReason: calc.validation.exclusionReason,
      ratingBefore: player === first ? ratingBeforeFirst : ratingBeforeSecond,
      ratingAfter: player.rating,
      delta: player.rating - (player === first ? ratingBeforeFirst : ratingBeforeSecond),
      expected: player === first ? round3(expectedFirst) : round3(1 - expectedFirst),
    });
  };

  applyTo(first, calc.side1, second);
  applyTo(second, calc.side2, first);

  first.matchesPlayed += 1;
  second.matchesPlayed += 1;
  if (firstWins) {
    first.wins += 1;
    second.losses += 1;
  } else {
    first.losses += 1;
    second.wins += 1;
  }
}

export function simulateCategory(playerCount = 24) {
  const count = Math.max(2, Math.min(PLAYER_NAMES.length, Math.round(playerCount)));
  const players = PLAYER_NAMES.slice(0, count).map((name, index) => createPlayer(name, index));
  const played = new Set();
  const rounds = Math.min(SIMULATION_ROUNDS, count - 1);

  for (let round = 1; round <= rounds; round += 1) {
    const pairs = pairRound(players, played);
    for (const [first, second] of pairs) {
      applyMatch(first, second, round, played);
    }
  }

  function headToHead(a, b) {
    const previous = a.matches.find((match) => match.opponent === b.name);
    if (!previous) return 0;
    return previous.result === "win" ? -1 : 1;
  }

  const ranked = [...players].sort(
    (a, b) =>
      b.rating - a.rating ||
      b.wins - a.wins ||
      headToHead(a, b) ||
      a.name.localeCompare(b.name)
  );

  return ranked.map((player, index) => {
    const matches = [...player.matches].sort(
      (a, b) => a.round - b.round || a.id.localeCompare(b.id)
    );
    const winDeltas = matches
      .filter((match) => match.result === "win")
      .map((match) => match.delta);
    const lossDeltas = matches
      .filter((match) => match.result === "loss")
      .map((match) => match.delta);

    const winRatingGain = winDeltas.reduce((total, delta) => total + delta, 0);
    const lossRatingDrop = lossDeltas.reduce((total, delta) => total + delta, 0);

    return {
      id: player.id,
      name: player.name,
      rank: index + 1,
      qualified: index < SIMULATION_QUALIFIERS,
      category: mprCategoryLabel(player.rating),
      startRating: SIMULATION_START_RATING,
      finalRating: player.rating,
      wins: player.wins,
      losses: player.losses,
      matchesPlayed: matches.length,
      ratingChange: player.rating - SIMULATION_START_RATING,
      winRatingGain,
      lossRatingDrop,
      avgWinGain: winDeltas.length ? round3(winRatingGain / winDeltas.length) : 0,
      avgLossDrop: lossDeltas.length ? round3(lossRatingDrop / lossDeltas.length) : 0,
      bestWinGain: winDeltas.length ? Math.max(...winDeltas) : 0,
      worstLossDrop: lossDeltas.length ? Math.min(...lossDeltas) : 0,
      matches,
    };
  });
}
