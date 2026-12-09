import assert from "node:assert/strict";
import test from "node:test";

import {
  buildGlobalStandings,
  qualificationClassOfRating,
  selectQualificationSlots,
} from "../../src/lib/tournaments/qualification-core.mjs";

const U1 = "11111111-1111-4111-8111-111111111111";
const U2 = "22222222-2222-4222-8222-222222222222";
const U3 = "33333333-3333-4333-8333-333333333333";
const U4 = "44444444-4444-4444-8444-444444444444";
const U5 = "55555555-5555-4555-8555-555555555555";
const U6 = "66666666-6666-4666-8666-666666666666";

const singlesMatch = (id, { winner, team1, team2, status = "confirmed", category = "mens_singles" }) => ({
  id,
  metadata: { category },
  match_results: [{ status, team1_score: team1, team2_score: team2, winner_team: winner }],
  match_participants: [
    { user_id: U1, team: 1, left_at: null },
    { user_id: U2, team: 2, left_at: null },
  ],
});

test("klasemen global menghitung kemenangan dan selisih game tanpa pendaftaran", () => {
  const rows = buildGlobalStandings({
    category: "mens_singles",
    doubles: false,
    matches: [
      singlesMatch("m1", { winner: 1, team1: 8, team2: 3 }),
      singlesMatch("m2", { winner: 2, team1: 4, team2: 8 }),
    ],
  });

  // Entri = user id; pemain masuk klasemen dari hasil pertandingan saja.
  assert.deepEqual(
    rows.map((row) => [row.entryId, row.played, row.wins, row.losses]),
    [
      [U1, 2, 1, 1],
      [U2, 2, 1, 1],
    ]
  );
  assert.equal(rows[0].gameDiff, 1);
  assert.equal(rows[0].rank, 1);
});

test("hasil yang belum dikonfirmasi tidak masuk klasemen", () => {
  const rows = buildGlobalStandings({
    category: "mens_singles",
    doubles: false,
    matches: [singlesMatch("m1", { winner: 1, team1: 8, team2: 3, status: "pending" })],
  });
  assert.deepEqual(rows, []);
});

test("hanya pertandingan pada kategori yang sama yang dihitung", () => {
  const rows = buildGlobalStandings({
    category: "mens_singles",
    doubles: false,
    matches: [singlesMatch("m1", { winner: 1, team1: 8, team2: 3, category: "mens_doubles" })],
  });
  assert.deepEqual(rows, []);
});

test("pemain yang tidak terdaftar tetap masuk klasemen global", () => {
  // Tidak ada daftar peserta: semua pemain yang bermain pada kategori ini dihitung.
  const rows = buildGlobalStandings({
    category: "mens_singles",
    doubles: false,
    matches: [
      {
        id: "m1",
        metadata: { category: "mens_singles" },
        match_results: [{ status: "confirmed", team1_score: 8, team2_score: 5, winner_team: 1 }],
        match_participants: [
          { user_id: U1, team: 1, left_at: null },
          { user_id: U3, team: 2, left_at: null },
        ],
      },
    ],
  });
  assert.deepEqual(rows.map((row) => row.entryId).sort(), [U1, U3].sort());
  assert.equal(rows[0].wins + rows[1].wins, 1);
});

test("ganda dihitung sebagai pasangan pada satu tim", () => {
  const rows = buildGlobalStandings({
    category: "mens_doubles",
    doubles: true,
    matches: [
      {
        id: "m1",
        metadata: { category: "mens_doubles" },
        match_results: [{ status: "confirmed", team1_score: 8, team2_score: 6, winner_team: 1 }],
        match_participants: [
          { user_id: U3, team: 1, left_at: null },
          { user_id: U4, team: 1, left_at: null },
          { user_id: U5, team: 2, left_at: null },
          { user_id: U6, team: 2, left_at: null },
        ],
      },
    ],
  });

  // Dua pasangan, masing-masing satu pertandingan; kunci pasangan dinormalisasi.
  assert.equal(rows.length, 2);
  assert.deepEqual([...rows[0].userIds].sort(), [U3, U4].sort());
  assert.deepEqual([...rows[1].userIds].sort(), [U5, U6].sort());
  assert.deepEqual(
    rows.map((row) => [row.played, row.wins]),
    [
      [1, 1],
      [1, 0],
    ]
  );
});

test("kelas kualifikasi memakai tiga filter; Intermediate/Upper Intermediate masuk intermediate", () => {
  assert.equal(qualificationClassOfRating(null), "beginner");
  assert.equal(qualificationClassOfRating(1999), "beginner");
  assert.equal(qualificationClassOfRating(2000), "beginner");
  assert.equal(qualificationClassOfRating(2999), "beginner");
  assert.equal(qualificationClassOfRating(3000), "intermediate");
  assert.equal(qualificationClassOfRating(3499), "intermediate");
  // Intermediate + Upper Intermediate digabung ke kelas Intermediate.
  assert.equal(qualificationClassOfRating(3500), "intermediate");
  assert.equal(qualificationClassOfRating(3999), "intermediate");
  assert.equal(qualificationClassOfRating(4000), "advanced");
  assert.equal(qualificationClassOfRating(4250), "advanced");
  assert.equal(qualificationClassOfRating(4999), "advanced");
});

test("slot Main Event: 8 besar Beginner + 8 besar Intermediate per kategori", () => {
  const rows = [
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({
      entryId: `b${n}`,
      rating: 1000,
    })),
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
      entryId: `i${n}`,
      rating: 3500,
    })),
    { entryId: "a1", rating: 4700 },
    { entryId: "a2", rating: 4800 },
  ];

  const qualified = selectQualificationSlots(rows);

  // Delapan teratas tiap kelas, urutan baris dipertahankan.
  for (let n = 1; n <= 8; n += 1) {
    assert.equal(qualified.has(`b${n}`), true, `beginner ${n}`);
    assert.equal(qualified.has(`i${n}`), true, `intermediate ${n}`);
  }
  assert.equal(qualified.has("b9"), false);
  assert.equal(qualified.has("b10"), false);
  assert.equal(qualified.has("i9"), false);
  // Advanced tidak memperebutkan slot.
  assert.equal(qualified.has("a1"), false);
  assert.equal(qualified.has("a2"), false);
  assert.equal(qualified.size, 16);
});

test("slot bisa dibatasi dan baris rusak tidak membuat crash", () => {
  const rows = [
    { entryId: "b1", rating: 1000 },
    { entryId: "b2", rating: 1000 },
    { entryId: "b3", rating: 1000 },
    { entryId: "i1", rating: 3500 },
    null,
    { entryId: "", rating: 1000 },
  ];

  const qualified = selectQualificationSlots(rows, { slots: 2 });
  assert.deepEqual([...qualified].sort(), ["b1", "b2", "i1"]);
});

test("peringkat kualifikasi ditentukan oleh rating, bukan jumlah kemenangan", () => {
  const rows = buildGlobalStandings({
    category: "mens_singles",
    doubles: false,
    matches: [
      // U1 menang dua kali, tetapi rating U2 lebih tinggi.
      singlesMatch("m1", { winner: 1, team1: 8, team2: 3 }),
      singlesMatch("m2", { winner: 1, team1: 8, team2: 5 }),
    ],
    ratings: { [U1]: 1000, [U2]: 1300 },
  });

  assert.deepEqual(
    rows.map((row) => [row.entryId, row.wins, row.rating]),
    [
      [U2, 0, 1300],
      [U1, 2, 1000],
    ]
  );
});

test("ganda memakai rata-rata MPR kedua pemain saat mengurutkan", () => {
  const rows = buildGlobalStandings({
    category: "mens_doubles",
    doubles: true,
    matches: [
      {
        id: "m1",
        metadata: { category: "mens_doubles" },
        match_results: [{ status: "confirmed", team1_score: 8, team2_score: 6, winner_team: 1 }],
        match_participants: [
          { user_id: U3, team: 1, left_at: null },
          { user_id: U4, team: 1, left_at: null },
          { user_id: U5, team: 2, left_at: null },
          { user_id: U6, team: 2, left_at: null },
        ],
      },
    ],
    ratings: { [U3]: 1200, [U4]: 1200, [U5]: 1100, [U6]: 1500 },
  });

  // Rata-rata tim U5/U6 1300 > U3/U4 1200, meski U3/U4 menang.
  assert.deepEqual(
    rows.map((row) => [row.rating, row.wins]),
    [
      [1300, 0],
      [1200, 1],
    ]
  );
});

test("rating bisa diberikan lewat map terpisah", () => {
  const rows = buildGlobalStandings({
    category: "mens_singles",
    doubles: false,
    matches: [singlesMatch("m1", { winner: 1, team1: 8, team2: 3 })],
    ratings: new Map([[U1, 1050], [U2, 1400]]),
  });

  assert.deepEqual(
    rows.map((row) => [row.entryId, row.rating]),
    [
      [U2, 1400],
      [U1, 1050],
    ]
  );
});
