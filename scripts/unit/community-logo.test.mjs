import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  COMMUNITY_LOGO_BUCKET,
  COMMUNITY_LOGO_MAX_BYTES,
  COMMUNITY_LOGO_MAX_DIMENSION,
  communityLogoStoragePath,
  communityLogoUrl,
  isCommunityLogoObjectKey,
  normalizeSupabaseBaseUrl,
} from "../../src/lib/community/logo-core.mjs";
import { buildCommunityRankings } from "../../src/lib/community/community-ranking-core.mjs";
import { readImageDimensions } from "../../src/lib/storage/image-dimensions.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

function buildVp8xHeader(width, height) {
  const bytes = new Uint8Array(30);
  const writeAscii = (offset, text) => {
    for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
  };

  writeAscii(0, "RIFF");
  // RIFF size is not read by the dimension parser.
  bytes[4] = 22;
  writeAscii(8, "WEBP");
  writeAscii(12, "VP8X");
  bytes[16] = 10; // chunk size, little-endian
  // bytes[20..23] are flags + reserved.
  const widthMinusOne = width - 1;
  const heightMinusOne = height - 1;
  bytes[24] = widthMinusOne & 0xff;
  bytes[25] = (widthMinusOne >> 8) & 0xff;
  bytes[26] = (widthMinusOne >> 16) & 0xff;
  bytes[27] = heightMinusOne & 0xff;
  bytes[28] = (heightMinusOne >> 8) & 0xff;
  bytes[29] = (heightMinusOne >> 16) & 0xff;
  return bytes;
}

test("logo constants match the 2 MB and 512 px policy", () => {
  assert.equal(COMMUNITY_LOGO_BUCKET, "community-logos");
  assert.equal(COMMUNITY_LOGO_MAX_BYTES, 2 * 1024 * 1024);
  assert.equal(COMMUNITY_LOGO_MAX_DIMENSION, 512);
});

test("logo paths are random, scoped to the community, and reject traversal", () => {
  const path = communityLogoStoragePath("c1", "webp", "random-id");
  assert.equal(path, "communities/c1/random-id.webp");
  assert.equal(communityLogoStoragePath("c1", "exe", "random"), "communities/c1/random.webp");
  assert.equal(isCommunityLogoObjectKey(path, "c1"), true);
  assert.equal(isCommunityLogoObjectKey(path, "c2"), false);
  assert.equal(isCommunityLogoObjectKey("communities/c1/../secret.webp", "c1"), false);
});

test("logo URLs are public and cache-busted by logo_updated_at", () => {
  assert.equal(
    communityLogoUrl("https://example.supabase.co", "communities/c1/logo.webp", "2026-11-29T10:00:00Z"),
    "https://example.supabase.co/storage/v1/object/public/community-logos/communities/c1/logo.webp?v=2026-11-29T10%3A00%3A00Z"
  );
  assert.match(
    communityLogoUrl("https://example.supabase.co/", "communities/c1/logo.webp", null),
    /\?v=1$/
  );
  assert.equal(communityLogoUrl(null, "communities/c1/logo.webp", "1"), null);
  assert.equal(communityLogoUrl("https://example.supabase.co", null, "1"), null);
});

test("logo URLs survive a project URL with a trailing backslash", () => {
  // Regresi: env NEXT_PUBLIC_SUPABASE_URL yang tersimpan dengan "\" di akhir
  // pernah menghasilkan URL "https://project.supabase.co\/storage/..." yang
  // ditolak optimizer Next.js (logo komunitas tampil rusak).
  const expected =
    "https://example.supabase.co/storage/v1/object/public/community-logos/communities/c1/logo.webp?v=1";
  assert.equal(
    communityLogoUrl("https://example.supabase.co\\/", "communities/c1/logo.webp", null),
    expected
  );
  assert.equal(
    communityLogoUrl("https://example.supabase.co\\\\", "communities/c1/logo.webp", null),
    expected
  );
  assert.equal(
    communityLogoUrl("  https://example.supabase.co/  ", "communities/c1/logo.webp", null),
    expected
  );
  assert.equal(normalizeSupabaseBaseUrl("https://example.supabase.co\\"), "https://example.supabase.co");
  assert.equal(normalizeSupabaseBaseUrl("ftp://example.supabase.co"), null);
  assert.equal(normalizeSupabaseBaseUrl("   "), null);
});

test("server dimension parser reads PNG and WebP headers", () => {
  const png = Uint8Array.from(
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      "base64"
    )
  );
  assert.deepEqual(readImageDimensions(png), { width: 1, height: 1 });
  assert.deepEqual(readImageDimensions(buildVp8xHeader(512, 300)), {
    width: 512,
    height: 300,
  });
  assert.equal(readImageDimensions(new Uint8Array([1, 2, 3])), null);
  assert.equal(readImageDimensions(buildVp8xHeader(10, 10).slice(0, 20)), null);
});

test("migration creates the public bucket and host-only storage policies", async () => {
  const sql = await read("supabase/migrations/00057_community_logo.sql");

  assert.match(sql, /ADD COLUMN IF NOT EXISTS logo_key TEXT/);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS logo_updated_at TIMESTAMPTZ/);
  assert.match(sql, /'community-logos'/);
  assert.match(sql, /2097152/);
  assert.match(sql, /ARRAY\['image\/jpeg', 'image\/png', 'image\/webp'\]/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.is_community_admin/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.is_community_logo_path_owner/);
  assert.match(sql, /CREATE POLICY community_logos_public_read/);
  assert.match(sql, /CREATE POLICY community_logos_host_insert/);
  assert.match(sql, /CREATE POLICY community_logos_host_delete/);
  assert.match(sql, /'community_logo'/);
});

test("logo service inspects bytes, caps dimensions, and removes the previous file", async () => {
  const storage = await read("src/lib/storage/supabase.ts");
  assert.match(storage, /inspectCommunityLogoObject/);
  assert.match(storage, /readImageDimensions/);
  assert.match(storage, /COMMUNITY_LOGO_MAX_DIMENSION/);
  assert.match(storage, /removeCommunityLogoObject/);

  const service = await read("src/lib/supabase/community-service.ts");
  assert.match(service, /setCommunityLogo/);
  assert.match(service, /removeCommunityLogo/);
  assert.match(service, /logo_updated_at/);
  assert.match(service, /previousKey && previousKey !== objectKey/);
  assert.match(service, /Logo tidak valid/);

  const route = await read("src/app/api/communities/[id]/logo/route.ts");
  assert.match(route, /requireApiRole\("host"\)/);
  assert.match(route, /setCommunityLogo/);
  assert.match(route, /removeCommunityLogo/);
});

test("the reusable logo component has sizes, fallback, alt text and lazy loading", async () => {
  const component = await read("src/components/community/community-logo.tsx");
  assert.match(component, /CommunityLogoSize/);
  assert.match(component, /role="img"/);
  assert.match(component, /alt=\{`Logo \$\{label\}`\}/);
  assert.match(component, /loading=\{priority \? "eager" : "lazy"\}/);
  assert.match(component, /Logo default/);
  // Logo yang gagal dimuat jatuh ke emblem default, bukan ikon gambar rusak.
  assert.match(component, /onError=\{\(\) => setFailedSrc\(imageSrc\)\}/);
  assert.match(component, /unoptimized=\{isPreviewSrc\}/);
  assert.match(component, /\^\(blob\|data\):/);
});

test("logo uploader compresses before upload and supports replace/remove", async () => {
  const uploader = await read("src/components/community/community-logo-uploader.tsx");
  assert.match(uploader, /COMMUNITY_LOGO_MAX_BYTES/);
  assert.match(uploader, /maxDimension: 512/);
  assert.match(uploader, /communityLogoStoragePath/);
  assert.match(uploader, /Ganti Logo/);
  assert.match(uploader, /Hapus Logo/);
  assert.match(uploader, /method: "DELETE"/);
});

test("community logos appear on community, match, and leaderboard surfaces", async () => {
  const communityPage = await read("src/app/communities/[id]/page.tsx");
  assert.match(communityPage, /<CommunityLogo/);

  const listPage = await read("src/app/communities/page.tsx");
  assert.match(listPage, /<CommunityLogo/);

  const matchCard = await read("src/components/matches/match-browser.tsx");
  assert.match(matchCard, /communityLogoUrl/);
  assert.match(matchCard, /<CommunityLogo/);

  const matchDetail = await read("src/components/matches/match-detail-client.tsx");
  assert.match(matchDetail, /communityLogoUrl/);

  const matchService = await read("src/lib/services/match-service.ts");
  assert.match(matchService, /communityLogoUrl/);
  assert.match(matchService, /loadMatchCommunities/);

  const leaderboard = await read("src/app/leaderboard/leaderboard-client.tsx");
  assert.match(leaderboard, /<CommunityLogo src=\{c\.logoUrl\}/);
});

test("community ranking keeps the logo URL", () => {
  const rankings = buildCommunityRankings(
    [{ id: "c1", name: "Alpha", logoUrl: "https://example.test/logo.webp" }],
    [{ community_id: "c1", user_id: "u1" }],
    [{ user_id: "u1", valid_match_count: 1 }]
  );
  assert.equal(rankings[0].logoUrl, "https://example.test/logo.webp");
});