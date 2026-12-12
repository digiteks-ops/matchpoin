import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const {
  BROADCAST_FOOTER,
  BROADCAST_MAX_MESSAGE_LENGTH,
  BROADCAST_MODES,
  MPR_MAX,
  MPR_MIN,
  buildBroadcastBody,
  dedupeRecipients,
  filterRecipientsByRating,
  isWithinRatingRange,
  normalizeBroadcastMode,
  parseRatingRange,
  renderBroadcastTemplate,
  summarizeRecipients,
  validateBroadcastInput,
} = await import("../../src/lib/notifications/broadcast-core.mjs");

const root = new URL("../../", import.meta.url);
const read = (relative) => readFile(new URL(relative, root), "utf8");

test("broadcast hanya mengenal dua mode dan menormalkan nilai asing ke all", () => {
  assert.deepEqual([...BROADCAST_MODES], ["all", "communities"]);
  assert.equal(normalizeBroadcastMode(" communities "), "communities");
  assert.equal(normalizeBroadcastMode("COMMUNITIES"), "communities");
  assert.equal(normalizeBroadcastMode("semua"), "all");
  assert.equal(normalizeBroadcastMode(null), "all");
});

test("rentang rating di-clamp ke skala MPR dan min/max ditukar bila terbalik", () => {
  assert.deepEqual(parseRatingRange(1200, 2000), { min: 1200, max: 2000 });
  assert.deepEqual(parseRatingRange(2000, 1200), { min: 1200, max: 2000 });
  assert.deepEqual(parseRatingRange(-50, 9999), { min: MPR_MIN, max: MPR_MAX });
  assert.deepEqual(parseRatingRange("", null), { min: null, max: null });
  assert.deepEqual(parseRatingRange("abc", "def"), { min: null, max: null });
});

test("rentang rating inklusif dan penerima tanpa rating dilewati bila ada batas", () => {
  const range = { min: 1200, max: 2000 };
  assert.equal(isWithinRatingRange(1200, range), true);
  assert.equal(isWithinRatingRange(2000, range), true);
  assert.equal(isWithinRatingRange(1199, range), false);
  assert.equal(isWithinRatingRange(2001, range), false);
  assert.equal(isWithinRatingRange(null, range), false);
  assert.equal(isWithinRatingRange(null, { min: null, max: null }), true);
  assert.equal(isWithinRatingRange(1500, null), true);
});

test("filter rating menandai yang di luar rentang tanpa mengubah yang sudah tidak eligible", () => {
  const recipients = [
    { userId: "a", rating: 1300, eligible: true, reason: null },
    { userId: "b", rating: 2500, eligible: true, reason: null },
    { userId: "c", rating: 1400, eligible: false, reason: "opt-out" },
  ];
  const filtered = filterRecipientsByRating(recipients, { min: 1200, max: 2000 });
  assert.equal(filtered[0].eligible, true);
  assert.equal(filtered[1].eligible, false);
  assert.equal(filtered[1].reason, "rating-di-luar-rentang");
  assert.equal(filtered[2].reason, "opt-out");
});

test("dedupe penerima mempertahankan kemunculan pertama dan membuang id kosong", () => {
  const recipients = [
    { userId: "a", name: "A" },
    { userId: "b", name: "B" },
    { userId: "a", name: "A lagi" },
    { userId: "", name: "kosong" },
    null,
  ];
  const unique = dedupeRecipients(recipients);
  assert.deepEqual(
    unique.map((recipient) => recipient.userId),
    ["a", "b"]
  );
  assert.equal(unique[0].name, "A");
});

test("template mengganti variabel dikenal dan membiarkan variabel asing", () => {
  const rendered = renderBroadcastTemplate(
    "Halo {nama}, turnamen di {komunitas}. Info: {situs} {asing}",
    { name: "Budi", communityName: "Tenis Bandung", siteUrl: "https://matchpoin.id" }
  );
  assert.equal(
    rendered,
    "Halo Budi, turnamen di Tenis Bandung. Info: https://matchpoin.id {asing}"
  );
  assert.equal(renderBroadcastTemplate("Halo {nama}", { name: null }), "Halo ");
  assert.equal(renderBroadcastTemplate(null), "");
});

test("body broadcast selalu menambahkan footer berhenti dan menolak template kosong", () => {
  assert.equal(buildBroadcastBody("  Pengumuman  "), `Pengumuman\n\n${BROADCAST_FOOTER}`);
  assert.equal(buildBroadcastBody("   "), "");
  assert.match(BROADCAST_FOOTER, /BERHENTI/);
});

test("validasi menolak pesan kosong, pesan kepanjangan, dan komunitas tanpa pilihan", () => {
  const empty = validateBroadcastInput({ mode: "all", message: "  " });
  assert.equal(empty.ok, false);
  assert.equal(empty.errors.some((error) => error.includes("wajib diisi")), true);

  const tooLong = validateBroadcastInput({
    mode: "all",
    message: "x".repeat(BROADCAST_MAX_MESSAGE_LENGTH + 1),
  });
  assert.equal(tooLong.ok, false);

  const noCommunity = validateBroadcastInput({
    mode: "communities",
    message: "Halo",
    communityIds: [],
  });
  assert.equal(noCommunity.ok, false);
  assert.equal(noCommunity.errors.some((error) => error.includes("komunitas")), true);

  const ok = validateBroadcastInput({
    mode: "communities",
    message: "  Halo {nama}  ",
    communityIds: ["c1", "c1", "c2", " ", 3],
    ratingMin: 1200,
    ratingMax: 2000,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.message, "Halo {nama}");
  assert.deepEqual(ok.communityIds, ["c1", "c2"]);
  assert.deepEqual(ok.ratingRange, { min: 1200, max: 2000 });
});

test("ringkasan penerima menghitung eligible dan dilewati", () => {
  const summary = summarizeRecipients([
    { userId: "a", eligible: true },
    { userId: "b", eligible: false },
    { userId: "c", eligible: true },
  ]);
  assert.deepEqual(summary, { eligibleCount: 2, skippedCount: 1 });
});

test("broadcast tidak terkena batas 30/pembuat/hari dan menghormati opt-out di outbox", async () => {
  const outbox = await read("src/lib/notifications/whatsapp-outbox.ts");
  const service = await read("src/lib/notifications/broadcast-service.ts");
  // Broadcast memakai jalur enqueue sendiri tanpa cek kuota pembuat.
  assert.match(outbox, /export async function enqueueBroadcastMessage\(/);
  const broadcastBlock = outbox.slice(outbox.indexOf("export async function enqueueBroadcastMessage("));
  assert.doesNotMatch(broadcastBlock.slice(0, 2000), /WA_MAX_PER_CREATOR_PER_DAY/);
  assert.match(broadcastBlock.slice(0, 2000), /retry-?opt-out|optOut/);
  // Service hanya mengantrekan penerima eligible dan merender template per penerima.
  assert.match(service, /preview\.recipients\.filter\(\(recipient\) => recipient\.eligible\)/);
  assert.match(service, /renderBroadcastTemplate\(/);
});