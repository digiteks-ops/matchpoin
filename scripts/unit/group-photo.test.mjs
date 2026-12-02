import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  GROUP_PHOTO_MAX_BYTES,
  GROUP_PHOTO_METADATA_KEY,
  readGroupPhoto,
  validateGroupPhoto,
  withGroupPhoto,
  withoutGroupPhoto,
} from "../../src/lib/matches/group-photo-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

// PNG 1x1 minimal: cukup agar magic bytes + chunk IEND terbaca.
const PNG_1X1 = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
  0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
  0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
  0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
  0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
  0x42, 0x60, 0x82,
]);

test("readGroupPhoto mengembalikan null bila metadata kosong", () => {
  assert.equal(readGroupPhoto(undefined), null);
  assert.equal(readGroupPhoto(null), null);
  assert.equal(readGroupPhoto({}), null);
  assert.equal(readGroupPhoto({ group_photo: {} }), null);
});

test("readGroupPhoto menolak path yang bukan di folder matches", () => {
  assert.equal(readGroupPhoto({ group_photo: { path: "avatars/x/y.webp" } }), null);
  assert.equal(readGroupPhoto({ group_photo: { path: "matches/../secret.webp" } }), null);
});

test("readGroupPhoto mengembalikan path dan pengunggah", () => {
  const photo = readGroupPhoto({
    group_photo: {
      path: "matches/m1/u1/a.webp",
      uploaded_by: "u1",
      uploaded_at: "2025-01-01T00:00:00.000Z",
    },
  });
  assert.deepEqual(photo, {
    path: "matches/m1/u1/a.webp",
    uploadedBy: "u1",
    uploadedAt: "2025-01-01T00:00:00.000Z",
  });
});

test("withGroupPhoto mengganti foto lama tanpa menghapus metadata lain", () => {
  const before = { category: "mens_doubles", format: "mexicano" };
  const after = withGroupPhoto(before, {
    path: "matches/m1/u1/a.webp",
    uploadedBy: "u1",
    uploadedAt: "2025-01-01T00:00:00.000Z",
  });

  assert.equal(after.category, "mens_doubles");
  assert.equal(after.format, "mexicano");
  assert.equal(after[GROUP_PHOTO_METADATA_KEY].path, "matches/m1/u1/a.webp");
  // Metadata asli tidak dimutasi.
  assert.equal(before[GROUP_PHOTO_METADATA_KEY], undefined);
});

test("hanya satu foto bersama: unggahan baru menggantikan yang lama", () => {
  const first = withGroupPhoto({}, { path: "matches/m1/u1/a.webp", uploadedAt: "2025-01-01T00:00:00.000Z" });
  const second = withGroupPhoto(first, { path: "matches/m1/u1/b.webp", uploadedAt: "2025-01-02T00:00:00.000Z" });
  assert.equal(readGroupPhoto(second).path, "matches/m1/u1/b.webp");
  assert.equal(Object.keys(second).length, 1);
});

test("withoutGroupPhoto menghapus referensi tapi mempertahankan metadata lain", () => {
  const metadata = withGroupPhoto({ category: "mens_singles" }, { path: "matches/m1/u1/a.webp" });
  const cleaned = withoutGroupPhoto(metadata);
  assert.equal(readGroupPhoto(cleaned), null);
  assert.equal(cleaned.category, "mens_singles");
});

test("validateGroupPhoto menerima gambar sah dan membuang metadata", () => {
  const result = validateGroupPhoto(PNG_1X1);
  assert.equal(result.ok, true);
  assert.equal(result.type, "image/png");
  assert.ok(result.bytes && result.bytes.length > 0);
});

test("validateGroupPhoto menolak berkas yang bukan gambar", () => {
  const result = validateGroupPhoto(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]));
  assert.equal(result.ok, false);
  assert.equal(result.type, null);
  assert.match(result.error, /JPG, PNG, atau WEBP/);
});

test("validateGroupPhoto menegakkan batas ukurannya sendiri", () => {
  assert.equal(GROUP_PHOTO_MAX_BYTES, 5 * 1024 * 1024);
  const oversized = new Uint8Array(GROUP_PHOTO_MAX_BYTES + 1);
  oversized.set(PNG_1X1);
  const result = validateGroupPhoto(oversized);
  assert.equal(result.ok, false);
  assert.match(result.error, /maksimal 5 MB/);
});

test("foto bersama opsional: tidak ada jalur yang mewajibkannya", async () => {
  const detail = await read("src/components/matches/match-detail-client.tsx");
  const submitRoute = await read("src/app/api/matches/[id]/submit-result/route.ts");

  // Foto bersama dirender sebagai panel terpisah, bukan bagian dari validasi kirim hasil.
  assert.match(detail, /<GroupPhotoPanel/);
  assert.match(detail, /photoUrl=\{match\.groupPhotoUrl/);
  assert.match(detail, /Foto bersama: opsional/);
  assert.doesNotMatch(submitRoute, /groupPhoto/i);
});

test("foto bersama disimpan di bucket publik match-results, bukan match-proofs", async () => {
  const storage = await read("src/lib/storage/supabase.ts");
  assert.match(storage, /MATCH_RESULT_BUCKET[\s\S]{0,200}match-results/);
  assert.match(storage, /export async function uploadMatchGroupPhoto/);
  // Key mengikuti layout RLS bucket: matches/{matchId}/{userId}/{uuid}.{ext}
  assert.match(storage, /matches\/\$\{input\.matchId\}\/\$\{input\.userId\}\//);
});

test("route foto bersama hanya menerima peserta atau penyelenggara", async () => {
  const route = await read("src/app/api/matches/[id]/group-photo/route.ts");
  const service = await read("src/lib/services/match-service.ts");

  assert.match(route, /export async function POST/);
  assert.match(route, /export async function DELETE/);
  assert.match(route, /validateGroupPhoto\(/);
  assert.match(service, /assertMatchPhotoAccess/);
  assert.match(service, /Hanya penyelenggara atau peserta pertandingan yang dapat mengubah foto bersama/);
});