import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (relative) => readFile(new URL(relative, root), "utf8");

const pagination = await read("src/lib/players/pagination.ts");
const paginationUi = await read("src/components/ui/pagination.tsx");
const service = await read("src/lib/supabase/public-player-service.ts");
const playersClient = await read("src/app/players/players-client.tsx");
const leaderboardClient = await read("src/app/leaderboard/leaderboard-client.tsx");
const playersRoute = await read("src/app/api/players/route.ts");
const leaderboardRoute = await read("src/app/api/leaderboard/route.ts");

test("satu konstanta ukuran halaman: 21 pemain, 20 leaderboard", () => {
  assert.match(pagination, /export const PLAYERS_PAGE_SIZE = 21;/);
  assert.match(pagination, /export const LEADERBOARD_PAGE_SIZE = 20;/);
  assert.match(playersClient, /PLAYERS_PAGE_SIZE/);
  assert.match(leaderboardClient, /LEADERBOARD_PAGE_SIZE/);
  assert.match(playersRoute, /PLAYERS_PAGE_SIZE/);
  assert.match(leaderboardRoute, /PLAYERS_PAGE_SIZE/);
});

test("paginasi dihitung di server dengan COUNT + LIMIT/OFFSET", () => {
  assert.match(service, /count: "exact"/);
  assert.match(service, /totalPagesFor\(total, pageSize\)/);
  assert.match(service, /const page = clampPage\(options\.page, totalPages\)/);
  assert.match(service, /const requestedFrom = pageOffset\(requestedPage, pageSize\)/);
  assert.match(service, /readPage\(pageOffset\(page, pageSize\)\)/);
  assert.match(service, /\.range\(from, to\)/);
});

test("urutan stabil memakai user_id sebagai tie-breaker unik", () => {
  assert.match(service, /return query\.order\("user_id", \{ ascending: true \}\);/);
  assert.match(service, /tie-breaker unik/i);
});

test("halaman tidak valid dijepit, bukan error", () => {
  assert.match(pagination, /export function parsePageParam/);
  assert.match(pagination, /return page >= 1 \? page : 1;/);
  assert.match(pagination, /export function clampPage/);
  assert.match(pagination, /Math\.min\(Math\.max\(1, Math\.trunc\(page\)\), lastPage\)/);
});

test("parameter pencarian/filter tetap ada saat pindah halaman", () => {
  for (const client of [playersClient, leaderboardClient]) {
    assert.match(client, /const params = new URLSearchParams\(searchParams\.toString\(\)\);/);
    assert.match(client, /params\.set\("page", String\(target\)\)/);
    assert.match(client, /hrefForPage/);
  }
});

test("pencarian baru mereset halaman ke 1", () => {
  assert.match(playersClient, /updateParams\(\{ q: searchInput\.trim\(\) \}, \{ resetPage: true, push: true \}\)/);
  assert.match(leaderboardClient, /updateParams\(\{ q: searchInput\.trim\(\) \}, \{ resetPage: true, push: true \}\)/);
});

test("UI paginasi disembunyikan bila hanya satu halaman", () => {
  assert.match(paginationUi, /if \(totalPages <= 1\) return null;/);
});

test("pencarian leaderboard memakai seluruh dataset, bukan halaman aktif", () => {
  assert.match(leaderboardClient, /params\.set\("search", search\)/);
  assert.match(leaderboardRoute, /search: query\.get\("search"\)/);
  assert.match(leaderboardRoute, /queryPublicPlayerPage\(\{/);
});