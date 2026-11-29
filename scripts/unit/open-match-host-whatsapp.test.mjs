import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const matchDetailPage = await read("src/app/matches/[id]/page.tsx");
const matchDetailClient = await read("src/components/matches/match-detail-client.tsx");

test("nomor WhatsApp host hanya dibuka untuk pemohon atau peserta", () => {
  assert.match(matchDetailPage, /getPlayerWhatsappNumber\(/);
  assert.match(matchDetailPage, /buildJoinRequestMessage\(/);
  assert.match(matchDetailPage, /whatsappChatUrl\(/);
  // Host sendiri dan pengunjung biasa tidak pernah menerima nomor host.
  assert.match(matchDetailPage, /if \(!isOrganizer && \(confirmed \|\| pending\)\)/);
  assert.match(matchDetailPage, /hostWhatsappUrl: null/);
});

test("pemohon melihat tombol Chat WhatsApp Host setelah mengajukan slot", () => {
  assert.match(matchDetailClient, /hostWhatsappUrl: string \| null/);
  assert.match(matchDetailClient, /viewer\.hostWhatsappUrl/);
  assert.match(matchDetailClient, /Chat WhatsApp Host/);
  assert.match(matchDetailClient, /target="_blank"/);
  assert.match(matchDetailClient, /rel="noopener noreferrer"/);
  // Peserta yang sudah diterima juga tetap bisa menghubungi host.
  assert.match(matchDetailClient, /!viewer\.isPending && !viewer\.isOrganizer/);
});

test("permohonan dapat dibatalkan selama masih menunggu persetujuan", () => {
  assert.match(matchDetailClient, /viewer\.isPending/);
  assert.match(matchDetailClient, /handleCancelRequest/);
  assert.match(matchDetailClient, /\/cancel-request/);
});