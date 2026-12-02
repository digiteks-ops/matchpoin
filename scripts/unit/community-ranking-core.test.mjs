import assert from "node:assert/strict";
import test from "node:test";

import { buildCommunityRankings } from "../../src/lib/community/community-ranking-core.mjs";

const communities = [
  { id: "c1", name: "Alpha", city: "Makassar" },
  { id: "c2", name: "Beta", city: "Gowa" },
  { id: "c3", name: "Empty", city: null },
];

const members = [
  { community_id: "c1", user_id: "u1" },
  { community_id: "c1", user_id: "u2" },
  { community_id: "c2", user_id: "u3" },
  { community_id: "c2", user_id: "u4" },
];

const players = [
  { user_id: "u1", valid_match_count: 5 },
  { user_id: "u2", valid_match_count: 3 },
  { user_id: "u3", valid_match_count: 2 },
  { user_id: "u4", valid_match_count: 1 },
];

test("ranks communities by total valid matches", () => {
  const rankings = buildCommunityRankings(communities, members, players);
  assert.deepEqual(
    rankings.map((entry) => entry.id),
    ["c1", "c2"]
  );
  assert.equal(rankings[0].totalValidMatches, 8);
  assert.equal(rankings[1].totalValidMatches, 3);
});

test("sorts by total valid matches before member count", () => {
  const rankings = buildCommunityRankings(
    [{ id: "a", name: "A" }, { id: "b", name: "B" }],
    [
      { community_id: "a", user_id: "ua1" },
      { community_id: "a", user_id: "ua2" },
      { community_id: "a", user_id: "ua3" },
      { community_id: "b", user_id: "ub" },
    ],
    [
      { user_id: "ua1", valid_match_count: 1 },
      { user_id: "ua2", valid_match_count: 1 },
      { user_id: "ua3", valid_match_count: 1 },
      { user_id: "ub", valid_match_count: 4 },
    ]
  );
  assert.deepEqual(rankings.map((entry) => entry.id), ["b", "a"]);
});

test("does not expose an average rating column", () => {
  const rankings = buildCommunityRankings(communities, members, players);
  assert.equal("averageRating" in rankings[0], false);
});

test("counts members, valid matches, and skips empty communities", () => {
  const rankings = buildCommunityRankings(communities, members, players);
  const alpha = rankings.find((entry) => entry.id === "c1");
  assert.equal(alpha.memberCount, 2);
  assert.equal(alpha.totalValidMatches, 8);
  assert.equal(rankings.some((entry) => entry.id === "c3"), false);
});

test("members without a rating still count toward member total", () => {
  const rankings = buildCommunityRankings(
    [{ id: "c1", name: "Alpha" }],
    [
      { community_id: "c1", user_id: "u1" },
      { community_id: "c1", user_id: "u2" },
    ],
    [{ user_id: "u1", valid_match_count: 1 }]
  );
  assert.equal(rankings[0].memberCount, 2);
  assert.equal(rankings[0].totalValidMatches, 1);
});
