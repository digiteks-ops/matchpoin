import assert from "node:assert/strict";
import test from "node:test";

import {
  PHOTO_PROOF_MAX_BYTES,
  detectImageType,
  extensionForImageType,
  stripImageMetadata,
  stripJpegMetadata,
  stripPngMetadata,
  stripWebpMetadata,
  validatePhotoProof,
} from "../../src/lib/matches/photo-proof-core.mjs";

function chunk(type, data) {
  const typeBytes = Array.from(type, (c) => c.charCodeAt(0));
  const length = data.length;
  const bytes = [
    (length >>> 24) & 0xff,
    (length >>> 16) & 0xff,
    (length >>> 8) & 0xff,
    length & 0xff,
    ...typeBytes,
    ...data,
    0x00,
    0x00,
    0x00,
    0x00, // CRC placeholder
  ];
  return bytes;
}

function buildPng(chunks) {
  const header = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const body = chunks.flatMap((c) => chunk(c.type, c.data));
  return Uint8Array.from([...header, ...body]);
}

function segment(marker, payload) {
  const length = payload.length + 2;
  return [0xff, marker, (length >> 8) & 0xff, length & 0xff, ...payload];
}

function buildJpeg(segments, scanData = [0x11, 0x22, 0x33]) {
  const out = [0xff, 0xd8];
  for (const seg of segments) out.push(...seg);
  out.push(...segment(0xda, [0x01, 0x01, 0x11, 0x00]));
  out.push(...scanData);
  out.push(0xff, 0xd9);
  return Uint8Array.from(out);
}

function buildWebp(chunks) {
  const payload = [];
  for (const c of chunks) {
    payload.push(...Array.from(c.fourcc, (ch) => ch.charCodeAt(0)));
    const size = c.data.length;
    payload.push(size & 0xff, (size >> 8) & 0xff, (size >> 16) & 0xff, (size >>> 24) & 0xff);
    payload.push(...c.data);
    if (size % 2) payload.push(0x00);
  }
  const total = 4 + payload.length;
  const out = [
    0x52, 0x49, 0x46, 0x46,
    total & 0xff, (total >> 8) & 0xff, (total >> 16) & 0xff, (total >>> 24) & 0xff,
    0x57, 0x45, 0x42, 0x50,
    ...payload,
  ];
  return Uint8Array.from(out);
}

test("detectImageType mengenali JPEG, PNG, dan WEBP dari isi berkas", () => {
  assert.equal(detectImageType(buildJpeg([segment(0xe0, [0x4a, 0x46, 0x49, 0x46])])), "image/jpeg");
  assert.equal(
    detectImageType(buildPng([{ type: "IHDR", data: new Array(13).fill(0) }])),
    "image/png"
  );
  assert.equal(
    detectImageType(buildWebp([{ fourcc: "VP8X", data: new Array(10).fill(0) }])),
    "image/webp"
  );
  assert.equal(detectImageType(Uint8Array.from([0x47, 0x49, 0x46, 0x38])), null);
  assert.equal(detectImageType(Uint8Array.from([0xff])), null);
});

test("validatePhotoProof menolak berkas kosong dan terlalu besar", () => {
  const empty = validatePhotoProof(new Uint8Array([]));
  assert.equal(empty.ok, false);
  assert.match(empty.error, /Berkas foto kosong/);

  const big = new Uint8Array(PHOTO_PROOF_MAX_BYTES + 1).fill(0xff);
  const tooBig = validatePhotoProof(big);
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.error, /Ukuran foto maksimal 1 MB/);
});

test("validatePhotoProof menolak gambar yang menyamar dengan ekstensi lain", () => {
  const text = new TextEncoder().encode("ini bukan gambar, hanya teks");
  const result = validatePhotoProof(text);
  assert.equal(result.ok, false);
  assert.match(result.error, /Format foto harus JPG, PNG, atau WEBP/);
});

test("stripJpegMetadata membuang APP1 (EXIF/GPS) tetapi mempertahankan data gambar", () => {
  const exifPayload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x01, 0x02];
  const jpeg = buildJpeg([
    segment(0xe0, [0x4a, 0x46, 0x49, 0x46]),
    segment(0xe1, exifPayload),
  ]);
  const stripped = stripJpegMetadata(jpeg);
  assert.ok(stripped);
  assert.equal(stripped.length < jpeg.length, true);
  // Tidak ada lagi marker APP0/APP1.
  assert.equal(stripped.includes(0xe1), false);
  assert.equal(stripped.includes(0xe0), false);
  // SOI, SOS, dan EOI tetap ada.
  assert.deepEqual(Array.from(stripped.slice(0, 2)), [0xff, 0xd8]);
  assert.equal(stripped[stripped.length - 2], 0xff);
  assert.equal(stripped[stripped.length - 1], 0xd9);
  assert.equal(stripJpegMetadata(Uint8Array.from([0x89, 0x50])), null);
});

test("stripPngMetadata membuang chunk EXIF dan teks", () => {
  const png = buildPng([
    { type: "IHDR", data: new Array(13).fill(1) },
    { type: "eXIf", data: [0x45, 0x78, 0x69, 0x66] },
    { type: "tEXt", data: [0x43, 0x6f, 0x6d, 0x6d, 0x65, 0x6e, 0x74, 0x00, 0x48, 0x69] },
    { type: "IDAT", data: new Array(8).fill(7) },
    { type: "IEND", data: [] },
  ]);
  const stripped = stripPngMetadata(png);
  assert.ok(stripped);
  const asText = String.fromCharCode(...stripped);
  assert.equal(asText.includes("eXIf"), false);
  assert.equal(asText.includes("tEXt"), false);
  assert.equal(asText.includes("IHDR"), true);
  assert.equal(asText.includes("IDAT"), true);
  assert.equal(asText.includes("IEND"), true);
  assert.equal(stripPngMetadata(Uint8Array.from([0xff, 0xd8])), null);
});

test("stripWebpMetadata membuang EXIF dan membersihkan flag VP8X", () => {
  const vp8x = new Array(10).fill(0);
  vp8x[0] = 0x0c; // bit EXIF + XMP
  const webp = buildWebp([
    { fourcc: "VP8X", data: vp8x },
    { fourcc: "EXIF", data: [0x45, 0x78, 0x69, 0x66] },
  ]);
  const stripped = stripWebpMetadata(webp);
  assert.ok(stripped);
  const asText = String.fromCharCode(...stripped);
  assert.equal(asText.includes("EXIF"), false);
  assert.equal(asText.includes("VP8X"), true);
  // Flags EXIF/XMP dibersihkan.
  const flagsIndex = asText.indexOf("VP8X") + 4 + 4;
  assert.equal(stripped[flagsIndex] & 0x08, 0);
  assert.equal(stripped[flagsIndex] & 0x04, 0);
  assert.equal(stripWebpMetadata(Uint8Array.from([0x52, 0x49, 0x46, 0x46])), null);
});

test("validatePhotoProof membersihkan metadata dan mempertahankan tipe", () => {
  const jpeg = buildJpeg([segment(0xe1, [0x45, 0x78, 0x69, 0x66])]);
  const result = validatePhotoProof(jpeg);
  assert.equal(result.ok, true);
  assert.equal(result.type, "image/jpeg");
  assert.ok(result.bytes);
  assert.equal(stripImageMetadata(jpeg).length, result.bytes.length);
  assert.equal(extensionForImageType("image/jpeg"), "jpg");
  assert.equal(extensionForImageType("image/png"), "png");
  assert.equal(extensionForImageType("image/webp"), "webp");
});
