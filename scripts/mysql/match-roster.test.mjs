import assert from "node:assert/strict";
import test from "node:test";
import {
  buildExplicitTeamRoster,
  buildFixedPairRoster,
  buildMatchRoster,
  logicalRosterSize,
  MatchRosterError,
} from "../../src/lib/mysql/match-roster-core.mjs";

const HOST = "11111111-1111-4111-8111-111111111111";
const PARTNER = "22222222-2222-4222-8222-222222222222";
const OPPONENT = "33333333-3333-4333-8333-333333333333";
const OPPONENT_PARTNER = "44444444-4444-4444-8444-444444444444";
const EXTRA = "55555555-5555-4555-8555-555555555555";

function privateDoubles(overrides = {}) {
  return buildMatchRoster({
    category: "mens_doubles",
    matchType: "private",
    organizerId: HOST,
    partnerUserId: PARTNER,
    opponentUserId: OPPONENT,
    opponentPartnerUserId: OPPONENT_PARTNER,
    ...overrides,
  });
}

test("singles plays with 2 players and doubles with 4", () => {
  assert.equal(logicalRosterSize("mens_singles"), 2);
  assert.equal(logicalRosterSize("womens_singles"), 2);
  assert.equal(logicalRosterSize("mens_doubles"), 4);
  assert.equal(logicalRosterSize("womens_doubles"), 4);
  assert.equal(logicalRosterSize("mixed_doubles"), 4);
});

test("singles with an opponent creates exactly two distinct players", () => {
  const roster = buildMatchRoster({
    category: "mens_singles",
    organizerId: HOST,
    opponentUserId: OPPONENT,
  });

  assert.equal(roster.maxPlayers, 2);
  assert.equal(roster.currentPlayers, 2);
  assert.equal(roster.status, "full");
  assert.equal(roster.isPrivate, true);
  assert.deepEqual(
    roster.participants.map((participant) => [
      participant.userId,
      participant.team,
      participant.isOrganizer,
    ]),
    [
      [HOST, 1, true],
      [OPPONENT, 2, false],
    ]
  );
  assert.deepEqual(roster.playerIdsToVerify, [OPPONENT]);
});

test("singles without an opponent keeps one open slot for an invite", () => {
  const roster = buildMatchRoster({
    category: "womens_singles",
    organizerId: HOST,
  });

  assert.equal(roster.maxPlayers, 2);
  assert.equal(roster.currentPlayers, 1);
  assert.equal(roster.status, "open");
  assert.equal(roster.participants.length, 1);
  assert.deepEqual(roster.playerIdsToVerify, []);
});

test("singles rejects the host as their own opponent", () => {
  assert.throws(
    () =>
      buildMatchRoster({
        category: "mens_singles",
        organizerId: HOST,
        opponentUserId: HOST,
      }),
    MatchRosterError
  );
});

test("singles rejects doubles-only partner slots", () => {
  assert.throws(
    () =>
      buildMatchRoster({
        category: "mens_singles",
        organizerId: HOST,
        partnerUserId: PARTNER,
      }),
    /Partner hanya berlaku untuk pertandingan ganda/
  );
});

test("open singles starts with the host and one open opponent slot", () => {
  const roster = buildMatchRoster({
    category: "mens_singles",
    matchType: "open",
    organizerId: HOST,
  });

  assert.equal(roster.matchType, "open");
  assert.equal(roster.isPrivate, false);
  assert.equal(roster.maxPlayers, 2);
  assert.equal(roster.currentPlayers, 1);
  assert.equal(roster.status, "open");
  assert.equal(roster.participants.length, 1);
  assert.equal(roster.participants[0].isOrganizer, true);
});

test("open singles rejects a manually chosen opponent", () => {
  assert.throws(
    () =>
      buildMatchRoster({
        category: "mens_singles",
        matchType: "open",
        organizerId: HOST,
        opponentUserId: OPPONENT,
      }),
    /terbuka tidak dapat menentukan sparring manual/
  );
});

test("private doubles creates exactly four unique players", () => {
  const roster = privateDoubles();

  assert.equal(roster.maxPlayers, 4);
  assert.equal(roster.currentPlayers, 4);
  assert.equal(roster.status, "full");
  assert.equal(roster.isPrivate, true);
  assert.deepEqual(
    roster.participants.map((participant) => participant.team),
    [1, 1, 2, 2]
  );
  assert.equal(
    new Set(roster.participants.map((participant) => participant.userId)).size,
    4
  );
  assert.deepEqual(
    roster.playerIdsToVerify.sort(),
    [PARTNER, OPPONENT, OPPONENT_PARTNER].sort()
  );
});

test("private doubles requires the full roster", () => {
  assert.throws(
    () => privateDoubles({ partnerUserId: null }),
    /wajib memilih partner dan 2 pemain sparring/
  );
  assert.throws(
    () => privateDoubles({ opponentUserId: null }),
    /wajib memilih partner dan 2 pemain sparring/
  );
  assert.throws(
    () => privateDoubles({ opponentPartnerUserId: null }),
    /wajib memilih partner dan 2 pemain sparring/
  );
});

test("private doubles rejects duplicated players", () => {
  assert.throws(
    () => privateDoubles({ partnerUserId: OPPONENT }),
    /harus berbeda/
  );
  assert.throws(
    () => privateDoubles({ opponentPartnerUserId: PARTNER }),
    /harus berbeda/
  );
  assert.throws(
    () => privateDoubles({ partnerUserId: HOST }),
    /harus berbeda/
  );
});

test("open doubles starts with the host and three open slots", () => {
  const roster = buildMatchRoster({
    category: "mixed_doubles",
    matchType: "open",
    organizerId: HOST,
  });

  assert.equal(roster.maxPlayers, 4);
  assert.equal(roster.currentPlayers, 1);
  assert.equal(roster.status, "open");
  assert.equal(roster.isPrivate, false);
  assert.deepEqual(roster.playerIdsToVerify, []);
});

test("open doubles rejects manual players instead of silently dropping them", () => {
  assert.throws(
    () =>
      buildMatchRoster({
        category: "mens_doubles",
        matchType: "open",
        organizerId: HOST,
        partnerUserId: PARTNER,
      }),
    /tidak dapat menentukan pemain manual/
  );
  assert.throws(
    () =>
      buildMatchRoster({
        category: "womens_doubles",
        matchType: "open",
        organizerId: HOST,
        opponentUserId: OPPONENT,
      }),
    /tidak dapat menentukan pemain lawan secara manual/
  );
});

test("open doubles with allowOpenPartner locks host partner while keeping opponent slots open", () => {
  const roster = buildMatchRoster({
    category: "mens_doubles",
    matchType: "open",
    organizerId: HOST,
    partnerUserId: PARTNER,
    allowOpenPartner: true,
  });
  assert.equal(roster.currentPlayers, 2);
  assert.equal(roster.maxPlayers, 4);
  assert.equal(roster.status, "open");
  assert.deepEqual(roster.participants, [
    { userId: HOST, team: 1, isOrganizer: true, role: "organizer" },
    { userId: PARTNER, team: 1, isOrganizer: false, role: "host_partner" },
  ]);

  assert.throws(
    () =>
      buildMatchRoster({
        category: "mens_doubles",
        matchType: "open",
        organizerId: HOST,
        partnerUserId: HOST,
        allowOpenPartner: true,
      }),
    /Partner host harus berbeda dari penyelenggara/
  );

  assert.throws(
    () =>
      buildMatchRoster({
        category: "mens_doubles",
        matchType: "open",
        organizerId: HOST,
        partnerUserId: PARTNER,
        opponentUserId: OPPONENT,
        allowOpenPartner: true,
      }),
    /tidak dapat menentukan pemain lawan secara manual/
  );
});

test("invalid category and match type are rejected", () => {
  assert.throws(
    () => buildMatchRoster({ category: "mixed_singles", organizerId: HOST }),
    /Kategori pertandingan tidak valid/
  );
  assert.throws(
    () =>
      buildMatchRoster({
        category: "mens_doubles",
        matchType: "public",
        organizerId: HOST,
      }),
    /Tipe pertandingan tidak valid/
  );
  assert.throws(
    () => buildMatchRoster({ category: "mens_singles", organizerId: "   " }),
    /Penyelenggara pertandingan tidak valid/
  );
});

test("explicit team roster builds a full singles match without an organizer player", () => {
  const roster = buildExplicitTeamRoster({
    category: "mens_singles",
    team1UserIds: [HOST],
    team2UserIds: [OPPONENT],
  });

  assert.equal(roster.isPrivate, true);
  assert.equal(roster.status, "full");
  assert.deepEqual(
    roster.participants.map((participant) => [participant.userId, participant.team]),
    [
      [HOST, 1],
      [OPPONENT, 2],
    ]
  );
});

test("explicit team roster builds a full doubles match without an organizer player", () => {
  const roster = buildExplicitTeamRoster({
    category: "mixed_doubles",
    team1UserIds: [HOST, PARTNER],
    team2UserIds: [OPPONENT, OPPONENT_PARTNER],
  });

  assert.equal(roster.isPrivate, true);
  assert.equal(roster.status, "full");
  assert.deepEqual(
    roster.participants.map((participant) => participant.team),
    [1, 1, 2, 2]
  );
});

test("explicit team roster rejects wrong sizes and duplicate players", () => {
  assert.throws(
    () =>
      buildExplicitTeamRoster({
        category: "mens_doubles",
        team1UserIds: [HOST],
        team2UserIds: [OPPONENT, OPPONENT_PARTNER],
      }),
    /2 pemain di setiap tim/
  );
  assert.throws(
    () =>
      buildExplicitTeamRoster({
        category: "mens_singles",
        team1UserIds: [HOST],
        team2UserIds: [HOST],
      }),
    /satu posisi/
  );
});

test("fixed pair roster locks the host pair and keeps remaining slots open", () => {
  const roster = buildFixedPairRoster({
    category: "mens_doubles",
    organizerId: HOST,
    hostRole: "host_and_play",
    pairs: [[HOST, PARTNER]],
  });

  assert.equal(roster.matchType, "open");
  assert.equal(roster.isPrivate, false);
  assert.equal(roster.maxPlayers, 4);
  assert.equal(roster.currentPlayers, 2);
  assert.equal(roster.status, "open");
  assert.deepEqual(
    roster.participants.map((participant) => [
      participant.userId,
      participant.team,
      participant.isOrganizer,
      participant.role,
    ]),
    [
      [HOST, 1, true, "organizer"],
      [PARTNER, 1, false, "host_partner"],
    ]
  );
  assert.deepEqual(roster.playerIdsToVerify, [PARTNER]);
});

test("fixed pair roster supports several pairs beyond four players", () => {
  const roster = buildFixedPairRoster({
    category: "mens_doubles",
    organizerId: HOST,
    hostRole: "host_and_play",
    pairs: [
      [HOST, PARTNER],
      [OPPONENT, OPPONENT_PARTNER],
    ],
  });

  assert.equal(roster.currentPlayers, 4);
  assert.equal(roster.maxPlayers, 4);
  assert.deepEqual(
    roster.participants.map((participant) => participant.team),
    [1, 1, 2, 2]
  );
});

test("fixed pair roster lets a non-playing host lock pairs without joining", () => {
  const roster = buildFixedPairRoster({
    category: "womens_doubles",
    organizerId: HOST,
    hostRole: "host_only",
    pairs: [
      [PARTNER, OPPONENT],
      [OPPONENT_PARTNER, EXTRA],
    ],
  });

  assert.equal(roster.currentPlayers, 4);
  assert.equal(roster.participants.some((participant) => participant.userId === HOST), false);
  assert.deepEqual(
    roster.participants.map((participant) => participant.team),
    [1, 1, 2, 2]
  );
});

test("fixed pair roster rejects invalid pair configurations", () => {
  assert.throws(
    () =>
      buildFixedPairRoster({
        category: "mens_doubles",
        organizerId: HOST,
        hostRole: "host_and_play",
        pairs: [],
      }),
    /minimal satu pasangan/
  );
  assert.throws(
    () =>
      buildFixedPairRoster({
        category: "mens_singles",
        organizerId: HOST,
        pairs: [[HOST, PARTNER]],
      }),
    /hanya berlaku untuk pertandingan ganda/
  );
  assert.throws(
    () =>
      buildFixedPairRoster({
        category: "mens_doubles",
        organizerId: HOST,
        hostRole: "host_and_play",
        pairs: [[PARTNER, PARTNER]],
      }),
    /dua pemain berbeda/
  );
  assert.throws(
    () =>
      buildFixedPairRoster({
        category: "mens_doubles",
        organizerId: HOST,
        hostRole: "host_and_play",
        pairs: [
          [HOST, PARTNER],
          [PARTNER, OPPONENT],
        ],
      }),
    /satu posisi/
  );
  assert.throws(
    () =>
      buildFixedPairRoster({
        category: "mens_doubles",
        organizerId: HOST,
        hostRole: "host_and_play",
        pairs: [[PARTNER, OPPONENT]],
      }),
    /Host harus berada di salah satu pasangan/
  );
  assert.throws(
    () =>
      buildFixedPairRoster({
        category: "mens_doubles",
        organizerId: HOST,
        hostRole: "host_only",
        pairs: [[HOST, PARTNER]],
      }),
    /Host hanya mengelola/
  );
});
