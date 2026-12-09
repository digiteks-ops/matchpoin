import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (relative) => readFile(new URL(relative, root), "utf8");

const migration = await read("supabase/migrations/00086_expire_stale_matches.sql");
const service = await read("src/lib/services/match-service.ts");
const route = await read("src/app/api/cron/expire-stale-matches/route.ts");
const vercel = await read("vercel.json");

test("migration defines a service-role-only stale match expirer", () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.expire_stale_matches\(/);
  assert.match(migration, /p_grace_days INTEGER DEFAULT 7/);
  assert.match(migration, /REVOKE ALL ON FUNCTION public\.expire_stale_matches\(INTEGER, INTEGER\) FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.expire_stale_matches\(INTEGER, INTEGER\) TO service_role/);
});

test("only non-terminal matches are expired and confirmed history is untouched", () => {
  assert.match(migration, /m\.status IN \('open', 'full', 'in_progress', 'pending'\)/);
  assert.match(migration, /SET status = 'expired'/);
  // A confirmed match is final history (00048b merged `completed` into it).
  assert.doesNotMatch(migration, /SET status = 'expired'[\s\S]{0,200}status = 'confirmed'/);
});

test("expiry skips open results and disputes and honours the grace period", () => {
  assert.match(migration, /r\.status IN \('pending', 'confirmed'\)/);
  assert.match(migration, /d\.status = 'open'/);
  assert.match(migration, /AT TIME ZONE 'Asia\/Makassar'/);
  assert.match(migration, /make_interval\(days =>/);
});

test("cron route is authorized and calls the RPC through the admin client", () => {
  assert.match(route, /isCronRequestAuthorized\(request\)/);
  assert.match(service, /export async function expireStaleMatches\(/);
  assert.match(service, /rpc\("expire_stale_matches", \{/);
  assert.match(service, /p_grace_days: graceDays/);
});

test("vercel schedules the stale match cron daily", () => {
  assert.match(vercel, /"\/api\/cron\/expire-stale-matches"/);
});

test("health endpoint exposes no env names or configuration details", async () => {
  const health = await read("src/app/api/health/route.ts");
  assert.doesNotMatch(health, /process\.env\.NEXT_PUBLIC_SUPABASE_URL/);
  assert.doesNotMatch(health, /process\.env\.NEXT_PUBLIC_SUPABASE_ANON_KEY/);
  assert.doesNotMatch(health, /anonKey|"configured"|"missing"/);
  assert.doesNotMatch(health, /environment:/);
});