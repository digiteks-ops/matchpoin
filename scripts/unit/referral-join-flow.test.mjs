import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("halaman referral tidak melakukan efek samping saat dirender", async () => {
  const page = await read("src/app/r/[code]/page.tsx");

  // Prefetch hanya menjalankan server render; tidak boleh ada tulis ke database
  // di jalur ini.
  assert.doesNotMatch(page, /requestJoinCommunity/);
  assert.doesNotMatch(page, /record_community_referral/);
  assert.doesNotMatch(page, /\.insert\(/);
  assert.doesNotMatch(page, /\.update\(/);
  assert.doesNotMatch(page, /\.delete\(/);

  // Auto-join dipindahkan ke komponen klien yang berjalan setelah hidrasi.
  assert.match(page, /ReferralJoinClient/);
  assert.match(page, /autoJoin\s*===\s*"1"/);
});

test("auto-join host dikirim lewat POST ke route khusus", async () => {
  const client = await read("src/app/r/[code]/referral-join-client.tsx");
  assert.match(client, /"use client"/);
  assert.match(client, /useEffect/);
  assert.match(client, /\/api\/communities\/referral-join/);
  assert.match(client, /method:\s*"POST"/);
  assert.match(client, /router\.replace/);

  const route = await read("src/app/api/communities/referral-join/route.ts");
  assert.match(route, /export async function POST/);
  assert.match(route, /auth\.getUser/);
  assert.match(route, /record_community_referral/);
  assert.match(route, /p_user_id:\s*user\.id/);
  assert.match(route, /p_code:\s*code/);
  assert.match(route, /status:\s*401/);
});

test("tautan referral host membawa penanda auto-join", async () => {
  const card = await read("src/components/community/referral-link-card.tsx");
  assert.match(card, /referralJoinPath\(code,\s*\{\s*autoJoin:\s*true\s*\}\)/);
  assert.match(card, /referralJoinUrl\(origin,\s*code,\s*\{\s*autoJoin:\s*true\s*\}\)/);
});

test("tautan pertandingan hanya mengajukan permohonan, bukan join langsung", async () => {
  const detail = await read("src/components/matches/match-detail-client.tsx");
  assert.match(detail, /autoRequest/);
  assert.doesNotMatch(detail, /autoJoin/);
  // Endpoint /join membuat baris pending dan menunggu persetujuan host.
  assert.match(detail, /\/api\/matches\/\$\{match\.id\}\/join/);
});

test("atribusi tautan pertandingan tidak memakai komunitas pembagi", async () => {
  const service = await read("src/lib/supabase/community-service.ts");
  const start = service.indexOf("export async function resolveMatchShareReferralCode");
  assert.ok(start >= 0);
  const body = service.slice(start, start + 1400);

  assert.doesNotMatch(body, /sharerId/);
  assert.doesNotMatch(body, /admin_id", input\.sharerId/);
  assert.match(body, /communityId/);
  assert.match(body, /organizerId/);
});