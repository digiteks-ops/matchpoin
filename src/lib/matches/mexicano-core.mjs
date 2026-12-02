// Mexicano schedule generator.
//
// The host enters a roster once, then the engine builds fair rounds:
//   - doubles: 4 players per court, singles: 2 players per court
//   - rating balance wins: doubles teams get close total ratings and singles
//     opponents get close ratings whenever the roster has complete ratings
//   - the strongest player in a court partners the weakest one when ratings are
//     unavailable, falling back to the host's roster/seed order
//   - players who already played the most sit out next so play counts stay even
//   - rotating tiers varies partners and opponents whenever the ratings allow it
//
// The module is pure and framework-free so the rules can be unit tested with
// `node --test scripts/unit`.

/** @typedef {"doubles" | "singles"} MexicanoMode */
/** @typedef {{ id: string, name: string, rating?: number | null }} MexicanoPlayer */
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
 * True when every player carries a usable numeric rating. Mexicano only uses
 * ratings for pairing when the whole roster is rated; otherwise a partially
 * rated roster would silently treat missing players as the weakest.
 *
 * @param {MexicanoPlayer[]} players
 * @returns {boolean}
 */
export function hasCompleteRatings(players) {
  if (!Array.isArray(players) || players.length === 0) return false;
  return players.every(
    (player) =>
      player &&
      typeof player.rating === "number" &&
      Number.isFinite(player.rating)
  );
}

/**
 * Build the effective strength order used for pairing.
 *
 * With complete ratings the roster is ordered by rating (highest first) and the
 * actual rating value is used to measure team balance. Without complete ratings
 * the host's seed/roster order is kept and the position acts as strength, which
 * is exactly the pre-rating Mexicano behaviour.
 *
 * @param {MexicanoPlayer[]} roster
 * @param {string[]} order
 * @returns {{ ratingAware: boolean, rankIndex: Map<string, number>, strength: Map<string, number> }}
 */
function buildStrengthContext(roster, order) {
  const orderIndex = new Map(order.map((id, index) => [id, index]));
  const ratingAware = hasCompleteRatings(roster);
  const ordered = [...roster].sort((a, b) => {
    if (ratingAware) {
      const ratingDiff = Number(b.rating) - Number(a.rating);
      if (ratingDiff !== 0) return ratingDiff;
    }
    return (orderIndex.get(a.id) ?? 0) - (orderIndex.get(b.id) ?? 0);
  });

  const rankIndex = new Map(ordered.map((player, index) => [player.id, index]));
  const strength = new Map(
    ordered.map((player, index) => [
      player.id,
      ratingAware ? Number(player.rating) : -index,
    ])
  );

  return { ratingAware, rankIndex, strength };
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
 * @param {string} a
 * @param {string} b
 */
function opponentKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/**
 * Singles opponent history, used to keep the closest-rating pairing from
 * repeating the same duel while fresh pairings are still available.
 * @param {MexicanoRound[]} rounds
 */
function buildOpponentCounts(rounds) {
  const counts = new Map();
  for (const round of rounds) {
    for (const match of round.matches) {
      const a = match.teamA[0];
      const b = match.teamB[0];
      if (!a || !b) continue;
      const key = opponentKey(a, b);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * Players with the highest play count rest first so the total games per player
 * stay level. `rotation` shifts the deterministic tie-breaker so the same people
 * are not always the ones resting when everyone is level.
 * @param {MexicanoPlayer[]} players
 * @param {number} restCount
 * @param {Map<string, number>} rankIndex
 * @param {Map<string, number>} playCounts
 * @param {number} rotation
 * @returns {Set<string>}
 */
function chooseResting(players, restCount, rankIndex, playCounts, rotation) {
  if (restCount <= 0) return new Set();
  const total = players.length;
  const ranked = [...players].sort((a, b) => {
    const playA = playCounts.get(a.id) ?? 0;
    const playB = playCounts.get(b.id) ?? 0;
    if (playA !== playB) return playB - playA;
    const keyA = (((rankIndex.get(a.id) ?? 0) + rotation) % total + total) % total;
    const keyB = (((rankIndex.get(b.id) ?? 0) + rotation) % total + total) % total;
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
 * @param {Map<string, number>} strength
 * @param {boolean} ratingAware
 * @param {number} roundIndex
 * @param {Map<string, number>} partnerCounts
 * @param {string} prefix
 * @returns {MexicanoMatch[]}
 */
function buildDoublesMatches(
  active,
  rankIndex,
  strength,
  ratingAware,
  roundIndex,
  partnerCounts,
  prefix
) {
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
      const strengthA =
        (strength.get(teamA[0].id) ?? 0) + (strength.get(teamA[1].id) ?? 0);
      const strengthB =
        (strength.get(teamB[0].id) ?? 0) + (strength.get(teamB[1].id) ?? 0);
      return { teamA, teamB, repeat, gap: Math.abs(strengthA - strengthB) };
    });

    let best;
    if (ratingAware) {
      // Rating balance always wins. Partner variety only breaks an exact tie so
      // the host keeps seeing different teams without weakening the match.
      best = scored.reduce((current, option) => {
        if (option.gap < current.gap) return option;
        if (option.gap === current.gap && option.repeat < current.repeat) return option;
        return current;
      });
    } else {
      // Fallback behaviour: only pairings within a small gap of the best split
      // are eligible, then the least-repeated one is used.
      const minGap = Math.min(...scored.map((option) => option.gap));
      const maxAllowedGap = minGap <= 1 ? minGap + 2 : minGap;
      const eligible = scored.filter((option) => option.gap <= maxAllowedGap);
      best = eligible.reduce((current, option) =>
        option.repeat < current.repeat ||
        (option.repeat === current.repeat && option.gap < current.gap)
          ? option
          : current
      );
    }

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
 * Singles pairing that balances each match by rating: the closest available
 * rating pair is selected first. Repeating an opponent costs a large penalty, so
 * fresh opponents are used whenever they exist.
 *
 * @param {MexicanoPlayer[]} ordered strongest to weakest
 * @param {Map<string, number>} rankIndex
 * @param {Map<string, number>} strength
 * @param {Map<string, number> | null} opponentCounts
 * @param {string} prefix
 * @returns {MexicanoMatch[]}
 */
function buildRatedSinglesMatches(ordered, rankIndex, strength, opponentCounts, prefix) {
  const strengthValues = ordered.map((player) => strength.get(player.id) ?? 0);
  const spread = Math.max(...strengthValues) - Math.min(...strengthValues);
  // Fresh opponents win over any rating gap; among fresh pairs the closest
  // rating still wins. Scaling by the roster spread keeps the rule valid for
  // both MPR (hundreds of points) and small rating scales.
  const repeatPenalty = Math.max(1, spread * (ordered.length + 1));
  const remaining = [...ordered];
  const matches = [];
  let matchIndex = 0;

  while (remaining.length >= 2) {
    let best = null;
    for (let i = 0; i < remaining.length; i += 1) {
      for (let j = i + 1; j < remaining.length; j += 1) {
        const a = remaining[i];
        const b = remaining[j];
        const repeat = opponentCounts?.get(opponentKey(a.id, b.id)) ?? 0;
        const gap = Math.abs((strength.get(a.id) ?? 0) - (strength.get(b.id) ?? 0));
        const score = repeat * repeatPenalty + gap;
        if (
          !best ||
          score < best.score ||
          (score === best.score &&
            (rankIndex.get(a.id) ?? 0) + (rankIndex.get(b.id) ?? 0) <
              (rankIndex.get(best.a.id) ?? 0) + (rankIndex.get(best.b.id) ?? 0))
        ) {
          best = { a, b, score };
        }
      }
    }

    remaining.splice(remaining.indexOf(best.a), 1);
    remaining.splice(remaining.indexOf(best.b), 1);
    if (opponentCounts) {
      const key = opponentKey(best.a.id, best.b.id);
      opponentCounts.set(key, (opponentCounts.get(key) ?? 0) + 1);
    }

    matchIndex += 1;
    matches.push({
      id: `${prefix}-${matchIndex}`,
      teamA: [best.a.id],
      teamB: [best.b.id],
    });
  }

  return matches;
}

/**
 * Circle-method pairings (also used by round-robin tournaments) guarantee that
 * singles opponents keep changing between rounds. This is the deterministic
 * fallback when the roster does not have complete ratings.
 * @param {MexicanoPlayer[]} active ranked strongest to weakest
 * @param {Map<string, number>} rankIndex
 * @param {number} roundIndex
 * @param {string} prefix
 * @param {{ ratingAware?: boolean, strength?: Map<string, number>, opponentCounts?: Map<string, number> | null }} [options]
 * @returns {MexicanoMatch[]}
 */
function buildSinglesMatches(active, rankIndex, roundIndex, prefix, options = {}) {
  const { ratingAware = false, strength = null, opponentCounts = null } = options;
  const ordered = [...active].sort((a, b) => byRank(a, b, rankIndex));
  const count = ordered.length;
  if (count < 2) return [];

  if (ratingAware && strength) {
    return buildRatedSinglesMatches(ordered, rankIndex, strength, opponentCounts, prefix);
  }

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
  const { ratingAware, rankIndex, strength } = buildStrengthContext(roster, order);
  const playCounts = computePlayCounts(previousRounds);
  const partnerCounts = buildPartnerCounts(previousRounds);
  const opponentCounts = buildOpponentCounts(previousRounds);
  const restCount = roster.length % perMatch;
  const generated = [];

  for (let offset = 0; offset < count; offset += 1) {
    const roundIndex = startIndex + offset;
    const resting = chooseResting(
      roster,
      restCount,
      rankIndex,
      playCounts,
      roundIndex * restCount
    );
    const active = roster
      .filter((player) => !resting.has(player.id))
      .sort((a, b) => byRank(a, b, rankIndex));

    const prefix = `r${roundIndex + 1}`;
    const matches =
      mode === "singles"
        ? buildSinglesMatches(active, rankIndex, roundIndex, prefix, {
            ratingAware,
            strength,
            opponentCounts,
          })
        : buildDoublesMatches(
            active,
            rankIndex,
            strength,
            ratingAware,
            roundIndex,
            partnerCounts,
            prefix
          );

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
 * Generate a schedule with an exact total number of matches, distributing play
 * time as evenly as possible.
 *
 * The old flow generated whole rounds and then cut the final round short. That
 * left the resting players chosen for a full round, so some players finished
 * with far fewer games than others (for example 9 players / 5 doubles matches
 * produced 1x vs 3x). Here every round knows how many courts are still needed,
 * and only the players with the lowest play count step on court. The result is
 * a play-count difference of at most one match for any roster/mode/match-count
 * combination.
 *
 * @param {{
 *   players: MexicanoPlayer[],
 *   mode: MexicanoMode,
 *   seedOrder?: string[] | null,
 *   matchCount: number,
 *   startIndex?: number,
 *   previousRounds?: MexicanoRound[],
 * }} input
 * @returns {MexicanoRound[]}
 */
export function generateSchedule(input) {
  const {
    players,
    mode,
    seedOrder = null,
    matchCount,
    startIndex = 0,
    previousRounds = [],
  } = input;

  const roster = players.filter((player) => player && player.id);
  const perMatch = playersPerMatch(mode);
  const perRound = matchesPerRound(roster, mode);
  const total = Math.floor(Number(matchCount));
  if (roster.length < perMatch || perRound <= 0 || !Number.isFinite(total) || total <= 0) {
    return [];
  }

  const order = normalizeSeedOrder(roster, seedOrder);
  const { ratingAware, rankIndex, strength } = buildStrengthContext(roster, order);
  const playCounts = computePlayCounts(previousRounds);
  const partnerCounts = buildPartnerCounts(previousRounds);
  const opponentCounts = buildOpponentCounts(previousRounds);
  const baseRest = roster.length % perMatch;
  let rotation = startIndex * baseRest;
  let roundIndex = startIndex;
  let remaining = total;
  const generated = [];

  while (remaining > 0) {
    const matchesInRound = Math.min(perRound, remaining);
    const restingCount = roster.length - matchesInRound * perMatch;
    const resting = chooseResting(roster, restingCount, rankIndex, playCounts, rotation);
    const active = roster
      .filter((player) => !resting.has(player.id))
      .sort((a, b) => byRank(a, b, rankIndex));

    const prefix = `r${roundIndex + 1}`;
    const matches =
      mode === "singles"
        ? buildSinglesMatches(active, rankIndex, roundIndex, prefix, {
            ratingAware,
            strength,
            opponentCounts,
          })
        : buildDoublesMatches(
            active,
            rankIndex,
            strength,
            ratingAware,
            roundIndex,
            partnerCounts,
            prefix
          );
    if (matches.length === 0) break;

    generated.push({ index: roundIndex, matches, resting: [...resting] });
    for (const match of matches) {
      for (const id of [...match.teamA, ...match.teamB]) {
        playCounts.set(id, (playCounts.get(id) ?? 0) + 1);
      }
    }

    rotation += restingCount;
    remaining -= matches.length;
    roundIndex += 1;
  }

  return generated;
}

/**
 * Tambah match ke jadwal yang sudah ada tanpa menyentuh match yang tersimpan.
 *
 * Dipakai tombol "+1 Match" setelah sebagian skor dikirim ke server: match
 * tersimpan tidak boleh berubah, jadi jadwal baru disambung di belakang memakai
 * sisa perhitungan jumlah main dan pasangan dari ronde sebelumnya. Pemain yang
 * paling sedikit bermain otomatis didahulukan, sehingga match tambahan tetap
 * adil dan tidak ada nama yang muncul dua kali dalam satu match.
 *
 * @param {{
 *   rounds: MexicanoRound[],
 *   players: MexicanoPlayer[],
 *   mode: MexicanoMode,
 *   seedOrder?: string[] | null,
 *   count?: number,
 * }} input
 * @returns {MexicanoRound[]} ronde lama ditambah ronde baru
 */
export function appendRounds(input) {
  const {
    rounds,
    players,
    mode,
    seedOrder = null,
    count = 1,
  } = input;

  const existing = Array.isArray(rounds) ? rounds : [];
  const roster = (Array.isArray(players) ? players : []).filter(
    (player) => player && player.id
  );
  const perMatch = playersPerMatch(mode);
  const wanted = Math.floor(Number(count));
  if (roster.length < perMatch || !Number.isFinite(wanted) || wanted <= 0) {
    return existing;
  }

  const nextIndex =
    existing.reduce((max, round) => Math.max(max, Number(round.index) + 1), 0) || 0;
  const order = normalizeSeedOrder(roster, seedOrder);

  const appended = generateSchedule({
    players: roster,
    mode,
    seedOrder: order,
    matchCount: wanted,
    startIndex: nextIndex,
    previousRounds: existing,
  });

  // generateSchedule berhenti sendiri bila roster tidak bisa mengisi satu match
  // penuh; ronde lama tetap dikembalikan apa adanya.
  return appended.length > 0 ? [...existing, ...appended] : existing;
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
 * Replace one player in a specific match while leaving saved matches in the
 * same round untouched. This lets the host substitute a player after some
 * matches are frozen: the frozen match keeps its recorded roster even when the
 * substitute also appears there.
 *
 * When the incoming player is active in another unsaved match of the round, the
 * two players are exchanged so no one appears twice. When the incoming player
 * is resting, the outgoing player takes the rest slot.
 *
 * @param {MexicanoRound} round
 * @param {string} matchId match being edited
 * @param {string} fromId player currently in the edited slot
 * @param {string} toId player selected by the host
 * @param {Iterable<string>} savedMatchIds matches that must not change
 * @returns {MexicanoRound}
 */
export function assignPlayerInRound(round, matchId, fromId, toId, savedMatchIds = []) {
  if (!round || fromId === toId) return round;

  const matches = round.matches.map((match) => ({
    ...match,
    teamA: [...match.teamA],
    teamB: [...match.teamB],
  }));
  const edited = matches.find((match) => match.id === matchId);
  if (!edited) return round;

  let fromSlot = null;
  for (const team of [edited.teamA, edited.teamB]) {
    const index = team.indexOf(fromId);
    if (index >= 0) {
      fromSlot = { team, index };
      break;
    }
  }
  if (!fromSlot) return round;

  // Tukar dengan pemain lain di match yang sama (mis. menukar pasangan atau
  // menukar sisi) agar tidak ada nama yang muncul dua kali.
  for (const team of [edited.teamA, edited.teamB]) {
    const index = team.indexOf(toId);
    if (index >= 0) {
      team[index] = fromId;
      fromSlot.team[fromSlot.index] = toId;
      return { ...round, matches };
    }
  }

  const saved = savedMatchIds instanceof Set ? savedMatchIds : new Set(savedMatchIds ?? []);

  // Tukar dengan pemain dari match lain yang belum tersimpan agar tidak ada
  // pemain ganda dalam satu ronde.
  for (const match of matches) {
    if (match.id === matchId || saved.has(match.id)) continue;
    for (const team of [match.teamA, match.teamB]) {
      const index = team.indexOf(toId);
      if (index >= 0) {
        team[index] = fromId;
        fromSlot.team[fromSlot.index] = toId;
        return { ...round, matches };
      }
    }
  }

  // Pemain yang sedang istirahat masuk, pemain lama pindah ke daftar istirahat.
  const resting = [...round.resting];
  const restIndex = resting.indexOf(toId);
  if (restIndex >= 0) {
    resting[restIndex] = fromId;
    fromSlot.team[fromSlot.index] = toId;
    return { ...round, matches, resting };
  }

  // Pemain berasal dari match tersimpan (atau di luar ronde ini): cukup isi
  // slot yang diedit. Match tersimpan tidak diubah sama sekali.
  fromSlot.team[fromSlot.index] = toId;
  return { ...round, matches };
}

/**
 * A manual swap rebuilds the edited round and every later round, so it is only
 * safe when none of those rounds has a saved score. A saved score in an earlier
 * round is untouched and therefore allowed.
 *
 * @param {Iterable<number>} savedRoundIndexes
 * @param {number} editedRoundIndex
 * @returns {boolean}
 */
export function isSwapSafe(savedRoundIndexes, editedRoundIndex) {
  for (const index of savedRoundIndexes) {
    if (Number(index) >= editedRoundIndex) return false;
  }
  return true;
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

  // Keep the host's requested total match count and rebuild the rest of the
  // schedule with the same fairness rule used by generateSchedule.
  const matchesBefore = flattenRounds(rounds.slice(0, roundIndex)).length;
  const totalMatches = flattenRounds(rounds).length;
  const remaining = Math.max(0, totalMatches - matchesBefore - edited.matches.length);

  const nextOrder = [...seedOrder];
  const fromIndex = nextOrder.indexOf(fromId);
  const toIndex = nextOrder.indexOf(toId);
  if (fromIndex >= 0 && toIndex >= 0) {
    nextOrder[fromIndex] = toId;
    nextOrder[toIndex] = fromId;
  }

  if (remaining > 0) {
    nextRounds.push(
      ...generateSchedule({
        players,
        mode,
        seedOrder: nextOrder,
        matchCount: remaining,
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