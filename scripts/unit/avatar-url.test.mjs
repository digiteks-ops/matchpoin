import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { avatarPublicUrl, normalizeAvatarUrl } from "../../src/lib/profile/avatar-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("normalizeAvatarUrl removes the double slash left by a trailing env slash", () => {
  assert.equal(
    normalizeAvatarUrl(
      "https://project.supabase.co//storage/v1/object/public/avatars/u1/avatar-1.webp"
    ),
    "https://project.supabase.co/storage/v1/object/public/avatars/u1/avatar-1.webp"
  );
});

test("normalizeAvatarUrl keeps a clean URL and rejects non-http values", () => {
  const clean = "https://project.supabase.co/storage/v1/object/public/avatars/u1/a.webp";
  assert.equal(normalizeAvatarUrl(clean), clean);
  assert.equal(normalizeAvatarUrl("avatars/u1/a.webp"), null);
  assert.equal(normalizeAvatarUrl(""), null);
  assert.equal(normalizeAvatarUrl(null), null);
});

test("avatarPublicUrl builds a clean public URL from a base with a trailing slash", () => {
  assert.equal(
    avatarPublicUrl("https://project.supabase.co/", "avatars/u1/avatar-1.webp"),
    "https://project.supabase.co/storage/v1/object/public/avatars/u1/avatar-1.webp"
  );
  assert.equal(avatarPublicUrl("https://project.supabase.co", ""), null);
});

test("compressImage rejects images too small to be a usable photo", async () => {
  // Berkas rusak dapat ter-decode sebagai 1×1; tanpa penjagaan ini hasilnya
  // tersimpan sebagai avatar satu piksel yang tampak seperti lingkaran kosong.
  const image = await read("src/lib/utils/image.ts");
  assert.match(image, /const MIN_USABLE_DIMENSION = \d+/);
  assert.match(image, /if \(width < MIN_USABLE_DIMENSION \|\| height < MIN_USABLE_DIMENSION\)/);
});

test("navbar avatar falls back to the OAuth photo before the icon", async () => {
  const navbar = await read("src/components/layout/navbar.tsx");
  const avatar = navbar.match(/function NavbarAvatar[\s\S]*?\n\}/)?.[0] ?? "";
  // Foto database diutamakan, metadata OAuth menjadi cadangan, ikon terakhir.
  assert.match(avatar, /user\.avatarFallbackUrl/);
  assert.match(avatar, /const current = candidates\[failedCount\] \?\? null/);
  assert.match(avatar, /onError=\{\(\) => setFailedCount\(\(count\) => count \+ 1\)\}/);
});
