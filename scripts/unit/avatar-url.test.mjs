import assert from "node:assert/strict";
import test from "node:test";

import { avatarPublicUrl, normalizeAvatarUrl } from "../../src/lib/profile/avatar-core.mjs";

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
