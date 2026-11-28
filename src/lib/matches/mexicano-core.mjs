// Mexicano schedule generator.
//
// The host enters a roster once, then the engine builds fair rounds:
//   - doubles: 4 players per court, singles: 2 players per court
//   - the strongest player in a court partners the weakest one
//   - players who already played the most sit out next so play counts stay even
//   - rotating tiers keeps partners and opponents varied between rounds
//
// The module is pure and framework-free so the rules can be unit tested with
// `node --test scripts/unit`.

/** @typedef {"doubles" | "singles"} MexicanoMode */
/** @typedef {{ id: string, name: string }} MexicanoPlayer */
/** @typedef {{ id: string, teamA: string[], teamB: string[] }} MexicanoMatch */
/** @typedef {{ index: number, matches: MexicanoMatch[], resting: string[] }} MexicanoRound */

export const MEXICANO_ROUND_MIN = 1;
export const MEXICANO_ROUND_MAX = 12;

/**
 * @param {MexicanoMode} mode
 * @returns {number}
 */
export function playersPerMatch(mode) {
  return mode === "singles" ? 2 : 4;
}

/**
 * Number of matches that fit in one internal round. The UI counts matches, not
 * rounds, but the generator still uses rounds to rotate rest fairly.
 *
 * @param {Array<{ id: string }>} players
 * @param {MexicanoMode} mode
 * @returns {number}
 */
export function matchesPerRound(players, mode) {
  return Math.floor((Array.isArray(players) ? players.length : 0) / playersPerMatch(mode));
}

/**
 * Upper bound for the "Jumlah Match" field for the current roster.
 *
 * @param {Array<{ id: string }>} players
 * @param {MexicanoMode} mode
 * @returns {number}
 */
export function maxMatchesForRoster(players, mode) {
  return MEXICANO_ROUND_MAX * matchesPerRound(players, mode);
}

/**
 * Suggest the result category from the selected players' genders. Returns null
 * when any selected player has no known gender, or when singles has mixed
 * genders (there is no mixed-singles category).
 *
 * @param {MexicanoMode} mode
 * @param {Array<{ gender?: string | null }>} players
 * @returns {"mens_singles" | "womens_singles" | "mens_doubles" | "womens_doubles" | "mixed_doubles" | null}
 */
export function suggestMatchCategory(mode, players) {
  const list = Array.isArray(players) ? players : [];
  if (list.length === 0) return null;

  const genders = [];
  for (const player of list) {
    if (player?.gender !== "male" && player?.gender !== "female") return null;
    genders.push(player.gender);
  }

  if (mode === "singles") {
    if (genders.every((gender) => gender === "female")) return "womens_singles";
    if (genders.every((gender) => gender === "male")) return "mens_singles";
    return null;
  }

  const hasMale = genders.includes("male");
  const hasFemale = genders.includes("female");
  if (hasMale && hasFemale) return "mixed_doubles";
  return hasFemale ? "womens_doubles" : "mens_doubles";
}

/**
 * Trim the last internal round so the schedule exposes exactly `count`
 * matches. Used when the host sets a total match count that is not a multiple
 * of the matches per round.
 *
 * @param {MexicanoRound[]} rounds
 * @param {number} count
 * @returns {MexicanoRound[]}
 */
export function limitRoundsToMatchCount(rounds, count) {
  let remaining = Math.max(0, Math.floor(count));
  const limited = [];

  for (const round of rounds) {
    if (remaining <= 0) break;
    const take = Math.min(round.matches.length, remaining);
    if (take <= 0) continue;
    limited.push(
      take === round.matches.length ? round : { ...round, matches: round.matches.slice(0, take) }
    );
    remaining -= take;
  }

  return limited;
}

/**
 * Flat match list for the UI. Rounds stay internal so rest rotation and fair
 * play counts keep working.
 *
 * @param {MexicanoRound[]} rounds
 * @returns {Array<MexicanoMatch & { roundIndex: number }>}
 */
export function flattenRounds(rounds) {
  return rounds.flatMap((round) =>
    round.matches.map((match) => ({ ...match, roundIndex: round.index }))
  );
}

/**
 * @param {Array<{ id: string }>} players
 * @param {string[] | null | undefined} seedOrder
 * @returns {string[]}
 */
export function normalizeSeedOrder(players, seedOrder) {
  const known = new Set(players.map((player) => player.id));
  const seen = new Set();
  const result = [];

  for (const id of seedOrder ?? []) {
    if (!known.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  for (const player of players) {
    if (seen.has(player.id)) continue;
    seen.add(player.id);
    result.push(player.id);
  }
  return result;
}

/**
 * Number of matches each player appears in.
 * @param {MexicanoRound[]} rounds
 * @returns {Map<string, number>}
 */
export function computePlayCounts(rounds) {
  const counts = new Map();
  for (const round of rounds) {
    for (const match of round.matches) {
      for (const id of [...match.teamA, ...match.teamB]) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/**
 * @param {string} a
 * @param {string} b
 */
function partnerKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * @param {MexicanoRound[]} rounds
 */
function buildPartnerCounts(rounds) {
  const counts = new Map();
  for (const round of rounds) {
    for (const match of round.matches) {
      for (const team of [match.teamA, match.teamB]) {
        if (team.length < 2) continue;
        const key = partnerKey(team[0], team[1]);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
  }
  return counts;
}

/**
 * Players with the highest play count rest first so the total games per player
 * stay level. The round index provides a deterministic tie-breaker so the same
 * people are not always the ones resting when everyone is level.
 * @param {MexicanoPlayer[]} players
 * @param {number} restCount
 * @param {Map<string, number>} rankIndex
 * @param {Map<string, number>} playCounts
 * @param {number} roundIndex
 * @returns {Set<string>}
 */
function chooseResting(players, restCount, rankIndex, playCounts, roundIndex) {
  if (restCount <= 0) return new Set();
  const total = players.length;
  const ranked = [...players].sort((a, b) => {
    const playA = playCounts.get(a.id) ?? 0;
    const playB = playCounts.get(b.id) ?? 0;
    if (playA !== playB) return playB - playA;
    const keyA = ((rankIndex.get(a.id) ?? 0) + roundIndex * restCount) % total;
    const keyB = ((rankIndex.get(b.id) ?? 0) + roundIndex * restCount) % total;
    return keyA - keyB;
  });
  return new Set(ranked.slice(0, restCount).map((player) => player.id));
}

/**
 * @param {MexicanoPlayer} a
 * @param {MexicanoPlayer} b
 * @param {Map<string, number>} rankIndex
 */
function byRank(a, b, rankIndex) {
  return (rankIndex.get(a.id) ?? 0) - (rankIndex.get(b.id) ?? 0);
}

/**
 * @param {MexicanoPlayer[]} active ranked strongest to weakest
 * @param {Map<string, number>} rankIndex
 * @param {number} roundIndex
 * @param {Map<string, number>} partnerCounts
 * @param {string} prefix
 * @returns {MexicanoMatch[]}
 */
function buildDoublesMatches(active, rankIndex, roundIndex, partnerCounts, prefix) {
  const courtCount = Math.floor(active.length / 4);
  if (courtCount === 0) return [];

  const tiers = [0, 1, 2, 3].map((tier) =>
    active.slice(tier * courtCount, (tier + 1) * courtCount)
  );
  const courts = Array.from({ length: courtCount }, () => []);

  for (let tier = 0; tier < 4; tier += 1) {
    for (let position = 0; position < courtCount; position += 1) {
      const court = (position + tier * roundIndex) % courtCount;
      courts[court].push(tiers[tier][position]);
    }
  }

  return courts.map((court, courtIndex) => {
    const sorted = [...court].sort((a, b) => byRank(a, b, rankIndex));
    const pairings = [
      [
        [sorted[0], sorted[3]],
        [sorted[1], sorted[2]],
      ],
      [
        [sorted[0], sorted[2]],
        [sorted[1], sorted[3]],
      ],
      [
        [sorted[0], sorted[1]],
        [sorted[2], sorted[3]],
      ],
    ];

    const scored = pairings.map(([teamA, teamB]) => {
      const repeat =
        (partnerCounts.get(partnerKey(teamA[0].id, teamA[1].id)) ?? 0) +
        (partnerCounts.get(partnerKey(teamB[0].id, teamB[1].id)) ?? 0);
      const strengthA = (rankIndex.get(teamA[0].id) ?? 0) + (rankIndex.get(teamA[1].id) ?? 0);
      const strengthB = (rankIndex.get(teamB[0].id) ?? 0) + (rankIndex.get(teamB[1].id) ?? 0);
      return { teamA, teamB, repeat, gap: Math.abs(strengthA - strengthB) };
    });

    // Balance wins over variety: only pairings within a small strength gap of
    // the best possible split are eligible, then the least-repeated one is used.
    const minGap = Math.min(...scored.map((option) => option.gap));
    const maxAllowedGap = minGap <= 1 ? minGap + 2 : minGap;
    const eligible = scored.filter((option) => option.gap <= maxAllowedGap);
    const best = eligible.reduce((current, option) =>
      option.repeat < current.repeat || (option.repeat === current.repeat && option.gap < current.gap)
        ? option
        : current
    );

    const { teamA, teamB } = best;
    const keyA = partnerKey(teamA[0].id, teamA[1].id);
    const keyB = partnerKey(teamB[0].id, teamB[1].id);
    partnerCounts.set(keyA, (partnerCounts.get(keyA) ?? 0) + 1);
    partnerCounts.set(keyB, (partnerCounts.get(keyB) ?? 0) + 1);

    return {
      id: `${prefix}-${courtIndex + 1}`,
      teamA: teamA.map((player) => player.id),
      teamB: teamB.map((player) => player.id),
    };
  });
}

/**
 * Circle-method pairings (also used by round-robin tournaments) guarantee that
 * singles opponents keep changing between rounds.
 * @param {MexicanoPlayer[]} active ranked strongest to weakest
 * @param {Map<string, number>} rankIndex
 * @param {number} roundIndex
 * @param {string} prefix
 * @returns {MexicanoMatch[]}
 */
function buildSinglesMatches(active, rankIndex, roundIndex, prefix) {
  const ordered = [...active].sort((a, b) => byRank(a, b, rankIndex));
  const count = ordered.length;
  if (count < 2) return [];

  const rotations = count > 2 ? roundIndex % (count - 1) : 0;
  let rotated = ordered;
  for (let step = 0; step < rotations; step += 1) {
    rotated = [rotated[0], rotated[count - 1], ...rotated.slice(1, count - 1)];
  }

  const matches = [];
  for (let index = 0; index < count / 2; index += 1) {
    matches.push({
      id: `${prefix}-${index + 1}`,
      teamA: [rotated[index].id],
      teamB: [rotated[count - 1 - index].id],
    });
  }
  return matches;
}

/**
 * Generate `count` rounds starting at `startIndex`. `previousRounds` keeps the
 * rest rotation and partner history continuous when regenerating after a manual
 * player change.
 *
 * @param {{
 *   players: MexicanoPlayer[],
 *   mode: MexicanoMode,
 *   seedOrder?: string[] | null,
 *   count: number,
 *   startIndex?: number,
 *   previousRounds?: MexicanoRound[],
 * }} input
 * @returns {MexicanoRound[]}
 */
export function generateRounds(input) {
  const {
    players,
    mode,
    seedOrder = null,
    count,
    startIndex = 0,
    previousRounds = [],
  } = input;

  const roster = players.filter((player) => player && player.id);
  const perMatch = playersPerMatch(mode);
  if (roster.length < perMatch || count <= 0) return [];

  const order = normalizeSeedOrder(roster, seedOrder);
  const rankIndex = new Map(order.map((id, index) => [id, index]));
  const playCounts = computePlayCounts(previousRounds);
  const partnerCounts = buildPartnerCounts(previousRounds);
  const restCount = roster.length % perMatch;
  const generated = [];

  for (let offset = 0; offset < count; offset += 1) {
    const roundIndex = startIndex + offset;
    const resting = chooseResting(roster, restCount, rankIndex, playCounts, roundIndex);
    const active = roster
      .filter((player) => !resting.has(player.id))
      .sort((a, b) => byRank(a, b, rankIndex));

    const prefix = `r${roundIndex + 1}`;
    const matches =
      mode === "singles"
        ? buildSinglesMatches(active, rankIndex, roundIndex, prefix)
        : buildDoublesMatches(active, rankIndex, roundIndex, partnerCounts, prefix);

    const round = {
      index: roundIndex,
      matches,
      resting: [...resting],
    };

    for (const match of matches) {
      for (const id of [...match.teamA, ...match.teamB]) {
        playCounts.set(id, (playCounts.get(id) ?? 0) + 1);
      }
    }

    generated.push(round);
  }

  return generated;
}

/**
 * Replace one player in a generated round. The incoming player keeps the slot
 * when they were resting, otherwise the two players exchange places so nobody
 * appears twice in the same round.
 *
 * @param {MexicanoRound} round
 * @param {string} fromId player currently in the edited slot
 * @param {string} toId player selected by the host
 * @returns {MexicanoRound}
 */
export function swapPlayerInRound(round, fromId, toId) {
  if (!round || fromId === toId) return round;

  const matches = round.matches.map((match) => ({
    ...match,
    teamA: [...match.teamA],
    teamB: [...match.teamB],
  }));
  const resting = [...round.resting];

  let fromSlot = null;
  let toSlot = null;
  for (const match of matches) {
    for (const team of [match.teamA, match.teamB]) {
      team.forEach((id, index) => {
        if (id === fromId) fromSlot = { team, index };
        if (id === toId) toSlot = { team, index };
      });
    }
  }

  const restingFrom = resting.indexOf(fromId);
  const restingTo = resting.indexOf(toId);

  if (toSlot) {
    if (!fromSlot) return round;
    const current = fromSlot.team[fromSlot.index];
    fromSlot.team[fromSlot.index] = toSlot.team[toSlot.index];
    toSlot.team[toSlot.index] = current;
  } else if (restingTo >= 0) {
    if (!fromSlot) return round;
    fromSlot.team[fromSlot.index] = toId;
    resting[restingTo] = fromId;
  } else if (fromSlot) {
    fromSlot.team[fromSlot.index] = toId;
  } else {
    return round;
  }

  return { ...round, matches, resting };
}

/**
 * Apply a manual swap in `editedRound` and rebuild every later round so the
 * rest rotation and balancing stay valid.
 *
 * @param {{
 *   players: MexicanoPlayer[],
 *   mode: MexicanoMode,
 *   seedOrder: string[],
 *   rounds: MexicanoRound[],
 *   roundIndex: number,
 *   fromId: string,
 *   toId: string,
 * }} input
 * @returns {{ rounds: MexicanoRound[], seedOrder: string[] }}
 */
export function regenerateAfterSwap(input) {
  const { players, mode, seedOrder, rounds, roundIndex, fromId, toId } = input;
  if (!rounds[roundIndex] || fromId === toId) {
    return { rounds, seedOrder };
  }

  const edited = swapPlayerInRound(rounds[roundIndex], fromId, toId);
  const nextRounds = [...rounds.slice(0, roundIndex), edited];
  const remaining = rounds.length - roundIndex - 1;

  const nextOrder = [...seedOrder];
  const fromIndex = nextOrder.indexOf(fromId);
  const toIndex = nextOrder.indexOf(toId);
  if (fromIndex >= 0 && toIndex >= 0) {
    nextOrder[fromIndex] = toId;
    nextOrder[toIndex] = fromId;
  }

  if (remaining > 0) {
    nextRounds.push(
      ...generateRounds({
        players,
        mode,
        seedOrder: nextOrder,
        count: remaining,
        startIndex: roundIndex + 1,
        previousRounds: nextRounds,
      })
    );
  }

  return { rounds: nextRounds, seedOrder: nextOrder };
}

/**
 * Minimal play-count spread across the roster. 0 means everyone played the same
 * number of matches.
 *
 * @param {MexicanoRound[]} rounds
 * @param {MexicanoPlayer[]} players
 * @returns {{ min: number, max: number, spread: number, counts: Map<string, number> }}
 */
export function playCountSummary(rounds, players) {
  const counts = computePlayCounts(rounds);
  const values = players.map((player) => counts.get(player.id) ?? 0);
  const min = values.length ? Math.min(...values) : 0;
  const max = values.length ? Math.max(...values) : 0;
  return { min, max, spread: max - min, counts };
}