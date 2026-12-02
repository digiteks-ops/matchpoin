import assert from "node:assert/strict";
import test from "node:test";

import { buildCommunityLeague } from "../../src/lib/community/community-league-core.mjs";

const members = [
  { user_id: "u1", full_name: "Andi", rating: 5200 },
  { user_id: "u2", full_name: "Budi", rating: 4100 },
  { user_id: "u3", full_name: "Citra", rating: null },
];

const singlesMatch = {
  id: "m1",
  match_results: [
    { team1_score: 6, team2_score: 4, winner_team: 1, status: "confirmed" },
  ],
  match_participants: [
    { user_id: "u1", team: 1, left_at: null },
    { user_id: "u2", team: 2, left_at: null },
  ],
};

const pendingMatch = {
  id: "m2",
  match_results: [
    { team1_score: 6, team2_score: 0, winner_team: 1, status: "pending" },
  ],
  match_participants: [
    { user_id: "u1", team: 1, left_at: null },
    { user_id: "u2", team: 2, left_at: null },
  ],
};

const doublesMatch = {
  id: "m3",
  match_results: [
    { team1_score: 2, team2_score: 6, winner_team: 2, status: "confirmed" },
  ],
  match_participants: [
    { user_id: "u1", team: 1, left_at: null },
    { user_id: "u2", team: 1, left_at: null },
    { user_id: "u3", team: 2, left_at: null },
    { user_id: "guest", team: 2, left_at: null },
  ],
};

test("peringkat Liga Komunitas ditentukan MPR, lalu kemenangan", () => {
  const league = buildCommunityLeague({ members, matches: [singlesMatch, doublesMatch] });

  assert.equal(league.totalMatches, 2);
  assert.deepEqual(
    league.rows.map((row) => row.userId),
    ["u1", "u2", "u3"]
  );
  assert.deepEqual(
    league.rows.map((row) => row.rank),
    [1, 2, 3]
  );
});

test("hanya hasil terkonfirmasi yang dihitung", () => {
  const league = buildCommunityLeague({ members, matches: [pendingMatch] });

  assert.equal(league.totalMatches, 0);
  assert.equal(league.rows[0].played, 0);
  assert.equal(league.rows[0].wins, 0);
});

test("pemain non-anggota tidak masuk Liga Komunitas", () => {
  const league = buildCommunityLeague({ members, matches: [doublesMatch] });

  assert.equal(league.rows.some((row) => row.userId === "guest"), false);
  assert.equal(league.rows.length, 3);
});

test("ganda memberi hasil yang sama ke kedua pemain satu tim", () => {
  const league = buildCommunityLeague({ members, matches: [doublesMatch] });
  const andi = league.rows.find((row) => row.userId === "u1");
  const budi = league.rows.find((row) => row.userId === "u2");

  assert.equal(andi.wins, 0);
  assert.equal(andi.losses, 1);
  assert.equal(andi.gameDiff, -4);
  assert.equal(budi.wins, 0);
  assert.equal(budi.losses, 1);
});

test("peserta yang keluar dari pertandingan tidak dihitung", () => {
  const league = buildCommunityLeague({
    members,
    matches: [
      {
        id: "m4",
        match_results: [
          { team1_score: 6, team2_score: 1, winner_team: 1, status: "confirmed" },
        ],
        match_participants: [
          { user_id: "u1", team: 1, left_at: null },
          { user_id: "u2", team: 2, left_at: "2026-11-30T00:00:00Z" },
        ],
      },
    ],
  });

  assert.equal(league.rows.find((row) => row.userId === "u1").played, 1);
  assert.equal(league.rows.find((row) => row.userId === "u2").played, 0);
});

test("rating sama dipecah oleh kemenangan, pemain tanpa rating paling bawah", () => {
  const league = buildCommunityLeague({
    members: [
      { user_id: "a", full_name: "A", rating: 4000 },
      { user_id: "b", full_name: "B", rating: 4000 },
      { user_id: "c", full_name: "C", rating: null },
    ],
    matches: [
      {
        id: "m5",
        match_results: [
          { team1_score: 6, team2_score: 3, winner_team: 1, status: "confirmed" },
        ],
        match_participants: [
          { user_id: "b", team: 1, left_at: null },
          { user_id: "c", team: 2, left_at: null },
        ],
      },
    ],
  });

  assert.deepEqual(
    league.rows.map((row) => row.userId),
    ["b", "a", "c"]
  );
});

test("nama tampilan dipakai sebelum full_name", () => {
  const league = buildCommunityLeague({
    members: [
      {
        user_id: "u1",
        full_name: "Nama Lengkap Lama",
        display_name: "Nama Panggilan",
        rating: 3000,
      },
    ],
    matches: [],
  });

  assert.equal(league.rows[0].name, "Nama Panggilan");
});

test("tanpa anggota dan pertandingan menghasilkan liga kosong", () => {
  const league = buildCommunityLeague({ members: [], matches: [] });
  assert.equal(league.totalMatches, 0);
  assert.deepEqual(league.rows, []);
});
