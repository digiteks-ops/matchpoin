import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  isAuthPath,
  isProtectedAppPath,
} from "../../src/lib/auth/protected-routes.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("protected routes include /admin and exclude auth pages", () => {
  assert.equal(isProtectedAppPath("/admin"), true);
  assert.equal(isProtectedAppPath("/admin/tournaments"), true);
  assert.equal(isProtectedAppPath("/dashboard"), true);
  assert.equal(isProtectedAppPath("/login"), false);
  assert.equal(isAuthPath("/login"), true);
  assert.equal(isAuthPath("/admin"), false);
});

test("image validation limits (source contract)", async () => {
  const image = await read("src/lib/utils/image.ts");
  assert.match(image, /ALLOWED_IMAGE_TYPES = \["image\/jpeg", "image\/png", "image\/webp"\]/);
  assert.match(image, /MAX_ORIGINAL_IMAGE_BYTES = 10 \* 1024 \* 1024/);
  assert.match(image, /Format foto harus JPG, PNG, atau WEBP/);
  assert.match(image, /Ukuran foto asli maksimal 10 MB/);
});

test("double-submit is prevented on the critical forms", async () => {
  const league = await read("src/app/tournament/daftar/page.tsx");
  // Halaman klasemen tanpa form pendaftaran, jadi tidak ada tombol submit.
  assert.doesNotMatch(league, /disabled=\{\s*regLoading \|\|/);
  const createForm = await read("src/components/matches/create-match-form.tsx");
  assert.match(createForm, /disabled=\{[\s\S]*?isSubmitting/);
  const photo = await read("src/components/matches/photo-upload.tsx");
  assert.match(photo, /disabled=\{isUploading \|\| disabled\}/);
});

test("admin surfaces are guarded server-side", async () => {
  const layout = await read("src/app/admin/layout.tsx");
  assert.match(layout, /requirePageRole\("admin", "\/admin"\)/);
  const approve = await read(
    "src/app/api/admin/tournaments/registrations/[id]/approve/route.ts"
  );
  assert.match(approve, /requireApiRole\("admin"\)/);
});

test("storage write policies pin the caller folder", async () => {
  const migration = await read("supabase/migrations/00022_rls_hardening.sql");
  assert.match(migration, /split_part\(name, '\/', 3\) = \(select auth\.uid\(\)\)::text/);
  assert.match(migration, /bucket_id = 'avatars'/);
});

test("registration rejection status stays 'rejected'", async () => {
  const sources = await Promise.all([
    read("src/app/tournament/page.tsx"),
    read("src/app/api/admin/tournaments/registrations/[id]/reject/route.ts"),
  ]);
  for (const source of sources) {
    assert.doesNotMatch(source, /['"]declined['"]/);
  }
});
const ratingService = await read("src/lib/services/rating-service.ts");
const adminResultRoute = await read("src/app/api/admin/matches/[id]/result/route.ts");
const adminResultPage = await read("src/app/admin/matches/[id]/result/page.tsx");

test("admin result path skips photos and confirms immediately", () => {
  assert.match(ratingService, /options: \{ asAdmin\?: boolean \}/);
  assert.match(ratingService, /const photoRequired = !asAdmin && !\(match\.organizer_id === userId && isVerifiedHost\)/);
  assert.match(ratingService, /status: asAdmin \? "confirmed" : "pending"/);
  assert.match(adminResultRoute, /requireApiRole\("admin"\)/);
  assert.match(adminResultPage, /requirePageRole\("admin"/);
});

test("foto bukti wajib bagi pemain dan disimpan di bucket privat", async () => {
  assert.match(ratingService, /Foto bukti hasil pertandingan wajib diunggah sebelum mengirim hasil\./);
  // Object key diikat ke matchId dan userId supaya pemain tidak menumpang
  // folder pemain lain.
  assert.match(
    ratingService,
    /path\.startsWith\(`matches\/\$\{input\.matchId\}\/proof\/\$\{userId\}\/`\)/
  );
  const submitRoute = await read("src/app/api/matches/[id]/submit-result/route.ts");
  assert.match(submitRoute, /photoProofPaths/);
  assert.match(submitRoute, /payload\.photoConfirmed !== true/);
  // Path buatan tidak cukup: server memeriksa objeknya benar-benar ada.
  assert.match(ratingService, /matchProofObjectExists/);
});

test("host-record photos also use the private proof bucket and strip metadata", async () => {
  const hostRecord = await read("src/lib/services/host-record-service.ts");
  assert.match(hostRecord, /validatePhotoProof/);
  assert.match(hostRecord, /uploadMatchProofObject/);
  assert.match(hostRecord, /photo_proofs: photoProofs/);
  assert.doesNotMatch(hostRecord, /getPublicUrl/);
  assert.doesNotMatch(hostRecord, /RESULTS_BUCKET/);
});
