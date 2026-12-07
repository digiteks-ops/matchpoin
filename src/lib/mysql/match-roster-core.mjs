const VALID_CATEGORIES = new Set([
  "mens_singles",
  "womens_singles",
  "mens_doubles",
  "womens_doubles",
  "mixed_doubles",
]);

export class MatchRosterError extends Error {
  constructor(message) {
    super(message);
    this.name = "MatchRosterError";
  }
}

export function isDoublesCategory(category) {
  return typeof category === "string" && category.includes("doubles");
}

export function logicalRosterSize(category) {
  return isDoublesCategory(category) ? 4 : 2;
}

function cleanId(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Builds the roster for a new match.
 *
 * Singles always play 1 vs 1. A private singles match selects the opponent up
 * front; an open singles match starts with the host only and the opponent slot
 * is filled later through join requests. Doubles always
 * play with 4 players. A private doubles match requires the full roster to be
 * selected up front, while an open doubles match starts with the host only and
 * fills the remaining slots through join requests/invitations. A player may
 * only occupy one slot per match.
 */
/**
 * Builds a complete team roster for administrative/tournament matches where
 * the organizer is not one of the players. Singles require one player per
 * side; doubles require two players per side. All players must be distinct.
 */
export function buildExplicitTeamRoster(input) {
  const category = input?.category;
  if (!VALID_CATEGORIES.has(category)) {
    throw new MatchRosterError("Kategori pertandingan tidak valid.");
  }

  const cleanTeam = (values) =>
    Array.isArray(values)
      ? values.map(cleanId).filter((value) => value !== null)
      : [];

  const team1 = cleanTeam(input?.team1UserIds);
  const team2 = cleanTeam(input?.team2UserIds);
  const playersPerTeam = isDoublesCategory(category) ? 2 : 1;

  if (team1.length !== playersPerTeam || team2.length !== playersPerTeam) {
    throw new MatchRosterError(
      isDoublesCategory(category)
        ? "Pertandingan ganda wajib memiliki 2 pemain di setiap tim."
        : "Pertandingan tunggal wajib memiliki 1 pemain di setiap sisi."
    );
  }

  const uniquePlayers = new Set([...team1, ...team2]);
  if (uniquePlayers.size !== playersPerTeam * 2) {
    throw new MatchRosterError("Setiap pemain hanya boleh mengisi satu posisi.");
  }

  const participants = [
    ...team1.map((userId, index) => ({
      userId,
      team: 1,
      isOrganizer: false,
      role: index === 0 ? "team1_captain" : "team1_partner",
    })),
    ...team2.map((userId, index) => ({
      userId,
      team: 2,
      isOrganizer: false,
      role: index === 0 ? "team2_captain" : "team2_partner",
    })),
  ];

  const maxPlayers = logicalRosterSize(category);
  return {
    category,
    matchType: "private",
    isPrivate: true,
    maxPlayers,
    currentPlayers: participants.length,
    status: participants.length >= maxPlayers ? "full" : "open",
    participants,
    playerIdsToVerify: participants.map((participant) => participant.userId),
  };
}

/**
 * Roster untuk pertandingan yang dibuat host tanpa ikut bermain
 * (`host_role = 'host_only'`). Host hanya mengelola, sehingga seluruh slot
 * pemain terbuka dan diisi lewat permohonan/undangan.
 */
export function buildHostOnlyRoster(input) {
  const category = input?.category;
  if (!VALID_CATEGORIES.has(category)) {
    throw new MatchRosterError("Kategori pertandingan tidak valid.");
  }

  const matchType = input?.matchType ?? "open";
  if (matchType !== "open") {
    throw new MatchRosterError(
      "Pertandingan tanpa host bermain harus terbuka agar pemain lain dapat mengisi slot."
    );
  }

  const logicalPlayers = logicalRosterSize(category);
  return {
    category,
    matchType,
    isPrivate: false,
    // matches.max_players punya batas bawah 2, termasuk untuk sesi coaching.
    maxPlayers: Math.max(2, logicalPlayers),
    currentPlayers: 0,
    status: "open",
    participants: [],
    playerIdsToVerify: [],
  };
}

/**
 * Roster untuk mode "Fix Partner": host mengunci beberapa pasangan pemain.
 *
 * Setiap pasangan wajib berisi dua pemain berbeda dan tidak boleh dipakai di
 * pasangan lain. Ketika host ikut bermain (`host_and_play`) host harus tepat
 * berada di satu pasangan; ketika host hanya mengelola (`host_only`) host tidak
 * menjadi peserta. Sisa slot tetap terbuka untuk pemain tanpa pasangan.
 */
export function buildFixedPairRoster(input) {
  const category = input?.category;
  if (!VALID_CATEGORIES.has(category)) {
    throw new MatchRosterError("Kategori pertandingan tidak valid.");
  }
  if (!isDoublesCategory(category)) {
    throw new MatchRosterError("Pasangan tetap hanya berlaku untuk pertandingan ganda.");
  }

  const organizerId = cleanId(input.organizerId);
  if (!organizerId) {
    throw new MatchRosterError("Penyelenggara pertandingan tidak valid.");
  }

  const hostPlays = input?.hostRole !== "host_only";
  const rawPairs = Array.isArray(input?.pairs) ? input.pairs : [];
  if (rawPairs.length === 0) {
    throw new MatchRosterError("Pasangan tetap minimal satu pasangan.");
  }

  const seen = new Set();
  const pairs = rawPairs.map((pair) => {
    const a = cleanId(Array.isArray(pair) ? pair[0] : null);
    const b = cleanId(Array.isArray(pair) ? pair[1] : null);
    if (!a || !b) {
      throw new MatchRosterError("Setiap pasangan tetap harus berisi dua pemain.");
    }
    if (a === b) {
      throw new MatchRosterError("Pasangan tetap harus berisi dua pemain berbeda.");
    }
    for (const id of [a, b]) {
      if (seen.has(id)) {
        throw new MatchRosterError("Setiap pemain hanya boleh mengisi satu posisi.");
      }
      seen.add(id);
    }
    return [a, b];
  });

  const organizerInPair = pairs.findIndex((pair) => pair.includes(organizerId));
  if (hostPlays && organizerInPair === -1) {
    throw new MatchRosterError("Host harus berada di salah satu pasangan tetap.");
  }
  if (!hostPlays && organizerInPair !== -1) {
    throw new MatchRosterError(
      "Host hanya mengelola, sehingga tidak boleh menjadi pemain yang dikunci."
    );
  }

  const participants = [];
  // Pasangan bergantian mengisi tim 1 dan tim 2. Bila host ikut bermain,
  // pasangan yang berisi host selalu ditempatkan di tim 1.
  const teams = pairs.map((_, index) => (index % 2 === 0 ? 1 : 2));
  if (hostPlays && organizerInPair > 0) {
    teams[organizerInPair] = 1;
    teams[0] = 2;
  }
  pairs.forEach((pair, index) => {
    for (const userId of pair) {
      const isOrganizer = userId === organizerId;
      participants.push({
        userId,
        team: isOrganizer ? 1 : teams[index],
        isOrganizer,
        role: isOrganizer ? "organizer" : index === organizerInPair ? "host_partner" : "opponent",
      });
    }
  });

  const currentPlayers = participants.length;
  return {
    category,
    matchType: "open",
    isPrivate: false,
    maxPlayers: Math.max(logicalRosterSize(category), currentPlayers),
    currentPlayers,
    status: "open",
    participants,
    playerIdsToVerify: participants
      .filter((participant) => !participant.isOrganizer)
      .map((participant) => participant.userId),
  };
}

export function buildMatchRoster(input) {
  const category = input?.category;
  if (!VALID_CATEGORIES.has(category)) {
    throw new MatchRosterError("Kategori pertandingan tidak valid.");
  }

  const organizerId = cleanId(input.organizerId);
  if (!organizerId) {
    throw new MatchRosterError("Penyelenggara pertandingan tidak valid.");
  }

  const doubles = isDoublesCategory(category);
  const requestedType = input.matchType;
  const matchType = requestedType ?? (doubles ? "open" : "private");
  if (matchType !== "open" && matchType !== "private") {
    throw new MatchRosterError("Tipe pertandingan tidak valid.");
  }

  const partnerUserId = cleanId(input.partnerUserId);
  const opponentUserId = cleanId(input.opponentUserId);
  const opponentPartnerUserId = cleanId(input.opponentPartnerUserId);

  const participants = [
    { userId: organizerId, team: 1, isOrganizer: true, role: "organizer" },
  ];

  if (!doubles) {
    if (partnerUserId || opponentPartnerUserId) {
      throw new MatchRosterError("Partner hanya berlaku untuk pertandingan ganda.");
    }
    if (matchType === "open" && opponentUserId) {
      throw new MatchRosterError(
        "Pertandingan tunggal terbuka tidak dapat menentukan sparring manual."
      );
    }
    if (opponentUserId) {
      if (opponentUserId === organizerId) {
        throw new MatchRosterError("Pemain sparring harus berbeda dari penyelenggara.");
      }
      participants.push({
        userId: opponentUserId,
        team: 2,
        isOrganizer: false,
        role: "opponent",
      });
    }
  } else if (matchType === "private") {
    if (!partnerUserId || !opponentUserId || !opponentPartnerUserId) {
      throw new MatchRosterError("Ganda privat wajib memilih partner dan 2 pemain sparring.");
    }
    const uniquePlayers = new Set([
      organizerId,
      partnerUserId,
      opponentUserId,
      opponentPartnerUserId,
    ]);
    if (uniquePlayers.size !== 4) {
      throw new MatchRosterError("Host, partner, dan pemain sparring harus berbeda.");
    }
    participants.push(
      { userId: partnerUserId, team: 1, isOrganizer: false, role: "host_partner" },
      { userId: opponentUserId, team: 2, isOrganizer: false, role: "opponent" },
      {
        userId: opponentPartnerUserId,
        team: 2,
        isOrganizer: false,
        role: "opponent_partner",
      }
    );
  } else {
    const allowOpenPartner = input?.allowOpenPartner === true;
    if (opponentUserId || opponentPartnerUserId) {
      throw new MatchRosterError(
        "Pertandingan ganda terbuka tidak dapat menentukan pemain lawan secara manual."
      );
    }
    if (partnerUserId) {
      if (!allowOpenPartner) {
        throw new MatchRosterError(
          "Pertandingan ganda terbuka tidak dapat menentukan pemain manual."
        );
      }
      if (partnerUserId === organizerId) {
        throw new MatchRosterError("Partner host harus berbeda dari penyelenggara.");
      }
      participants.push({
        userId: partnerUserId,
        team: 1,
        isOrganizer: false,
        role: "host_partner",
      });
    }
  }

  const maxPlayers = logicalRosterSize(category);
  const currentPlayers = participants.length;

  return {
    category,
    matchType,
    isPrivate: matchType === "private",
    maxPlayers,
    currentPlayers,
    status: currentPlayers >= maxPlayers ? "full" : "open",
    participants,
    playerIdsToVerify: participants
      .filter((participant) => !participant.isOrganizer)
      .map((participant) => participant.userId),
  };
}
