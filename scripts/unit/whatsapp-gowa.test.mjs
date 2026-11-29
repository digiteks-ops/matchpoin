import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (relative) => readFile(new URL(relative, root), "utf8");

const {
  INVITE_RATING_RANGE,
  MAX_INVITES_PER_SEND,
  OUTBOX_BATCH_LIMIT,
  OUTBOX_MAX_ATTEMPTS,
  WA_MAX_GLOBAL_PER_HOUR,
  WA_MAX_PER_CREATOR_PER_DAY,
  buildMatchInvitationMessage,
  buildResultSubmittedWhatsappMessage,
  isWhatsappStopCommand,
  maskWhatsappNumber,
  toWhatsappJid,
} = await import("../../src/lib/notifications/whatsapp-core.mjs");

const migration = await read("supabase/migrations/00062_phase5b_whatsapp_gowa.sql");
const gowaClient = await read("src/lib/notifications/gowa-client.ts");
const sender = await read("src/lib/notifications/whatsapp-sender.ts");
const outbox = await read("src/lib/notifications/whatsapp-outbox.ts");
const webhook = await read("src/app/api/webhooks/gowa/route.ts");
const service = await read("src/lib/notifications/whatsapp-service.ts");
const inviteService = await read("src/lib/services/match-invite-service.ts");
const envExample = await read(".env.example");

async function clientFiles() {
  const entries = await readdir(new URL("src", root), { recursive: true });
  const files = entries.filter((entry) => /\.(ts|tsx)$/.test(entry)).map((e) => e.replace(/\\/g, "/"));
  const result = [];
  for (const file of files) {
    const source = await readFile(new URL(`src/${file}`, root), "utf8");
    if (/^\s*["']use client["']/m.test(source)) result.push({ file, source });
  }
  return result;
}

test("nomor WhatsApp dinormalkan, disamarkan, dan dipetakan ke JID GOWA", () => {
  assert.equal(toWhatsappJid("0812-3456-7890"), "6281234567890@s.whatsapp.net");
  assert.equal(toWhatsappJid("+62 812 3456 7890"), "6281234567890@s.whatsapp.net");
  assert.equal(toWhatsappJid("123"), "");
  assert.equal(maskWhatsappNumber("081234567890"), "0812****890");
  assert.equal(maskWhatsappNumber("bukan-nomor"), "");
});

test("perintah berhenti dikenali tanpa peka huruf besar/kecil", () => {
  assert.equal(isWhatsappStopCommand("BERHENTI"), true);
  assert.equal(isWhatsappStopCommand(" stop "), true);
  assert.equal(isWhatsappStopCommand("halo"), false);
  assert.equal(isWhatsappStopCommand(null), false);
});

test("konstanta undangan dan batas pengiriman sesuai spesifikasi", () => {
  assert.equal(INVITE_RATING_RANGE, 100);
  assert.equal(MAX_INVITES_PER_SEND, 50);
  assert.equal(OUTBOX_BATCH_LIMIT, 5);
  assert.equal(OUTBOX_MAX_ATTEMPTS, 3);
  assert.equal(WA_MAX_PER_CREATOR_PER_DAY, 30);
  assert.equal(WA_MAX_GLOBAL_PER_HOUR, 60);
});

test("pesan undangan memuat tautan /undangan dan petunjuk berhenti", () => {
  const message = buildMatchInvitationMessage({
    inviterName: "Budi",
    matchTitle: "Tenis Pagi",
    matchDate: "2026-12-01",
    startTime: "07:00:00",
    courtName: "Lapangan A",
    appUrl: "https://matchpoin.web.id/",
    invitationId: "abc-123",
  });
  assert.match(message, /Budi/);
  assert.match(message, /Tenis Pagi/);
  assert.match(message, /https:\/\/matchpoin\.web\.id\/undangan\/abc-123/);
  assert.match(message, /BERHENTI/);
});

test("pesan hasil pertandingan memuat tenggat 24 jam dan tautan match", () => {
  const message = buildResultSubmittedWhatsappMessage({
    matchTitle: "Tenis Sore",
    appUrl: "https://matchpoin.web.id",
    matchId: "match-1",
  });
  assert.match(message, /24 jam/);
  assert.match(message, /https:\/\/matchpoin\.web\.id\/matches\/match-1/);
  assert.match(message, /BERHENTI/);
});

test("migrasi menambah outbox, undangan, opt-out, dan klaim atomik", () => {
  assert.match(migration, /ADD COLUMN IF NOT EXISTS wa_opt_out BOOLEAN NOT NULL DEFAULT false/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.whatsapp_outbox/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.match_invitations/);
  assert.match(migration, /UNIQUE \(match_id, invitee_id\)/);
  assert.match(migration, /FOR UPDATE SKIP LOCKED/);
  assert.match(migration, /claim_whatsapp_outbox/);
  assert.match(migration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /ADD VALUE IF NOT EXISTS 'match_invitation'/);
  assert.match(migration, /status IN \('queued', 'sending', 'sent', 'failed'\)/);
});

test("migrasi kompatibel dengan tabel undangan lama (enum invitation_status)", () => {
  // Live DB sudah punya match_invitations(invitee_id, status invitation_status,
  // expires_at NOT NULL). Migrasi harus menyesuaikan, bukan membuat tabel kedua.
  assert.match(migration, /CREATE TYPE public\.invitation_status AS ENUM/);
  assert.match(migration, /ALTER TYPE public\.invitation_status ADD VALUE IF NOT EXISTS 'queued'/);
  assert.match(migration, /ALTER TYPE public\.invitation_status ADD VALUE IF NOT EXISTS 'sent'/);
  assert.match(migration, /ALTER TYPE public\.invitation_status ADD VALUE IF NOT EXISTS 'failed'/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS target_rating INTEGER/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS queued_at TIMESTAMPTZ/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ/);
  assert.match(migration, /ALTER COLUMN expires_at SET DEFAULT/);
  // Bersihkan constraint sisa versi lama bila pernah ada.
  assert.match(migration, /DROP CONSTRAINT IF EXISTS chk_match_invitations_status/);
  // DDL untuk kolom enum tidak boleh memakai label baru (PostgreSQL melarangnya
  // dalam transaksi yang sama dengan ALTER TYPE ADD VALUE).
  assert.doesNotMatch(migration, /ALTER COLUMN status SET DEFAULT 'queued'/);
  assert.doesNotMatch(migration, /CHECK \(status IN \('queued', 'sent'/);
});

test("label enum invitation_status di-COMMIT sebelum tabel undangan memakainya", () => {
  const addedAt = migration.indexOf("ADD VALUE IF NOT EXISTS 'failed'");
  const tableAt = migration.indexOf("CREATE TABLE IF NOT EXISTS public.match_invitations");
  assert.ok(addedAt > -1, "harus ada ALTER TYPE ADD VALUE");
  assert.ok(tableAt > addedAt, "tabel harus dibuat setelah label enum ditambah");
  const between = migration.slice(addedAt, tableAt);
  assert.match(between, /^COMMIT;/m, "harus ada COMMIT di antara blok enum dan blok tabel");
});

test("migrasi aman ditempel di SQL Editor (tanpa dollar-quote tanpa nama)", () => {
  // Editor SQL Supabase memotong query panjang; dollar-quote tanpa nama
  // membuat seluruh berkas gagal dengan "unterminated dollar-quoted string".
  assert.doesNotMatch(migration, /\$\$/, "jangan memakai dollar-quote tanpa nama");
  const tags = [...migration.matchAll(/\$([a-z_]+)\$/g)].map((match) => match[1]);
  assert.ok(tags.length > 0, "blok PL/pgSQL harus memakai tag bernama");
  const counts = new Map();
  for (const tag of tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  for (const [tag, count] of counts) {
    assert.equal(count % 2, 0, `tag $${tag}$ harus berpasangan (buka + tutup)`);
  }
  // Setiap blok harus bisa dijalankan sendiri-sendiri.
  assert.equal((migration.match(/^BEGIN;$/gm) ?? []).length, (migration.match(/^COMMIT;$/gm) ?? []).length);
});

test("klien GOWA hanya memakai endpoint resmi dan tidak membocorkan kredensial", () => {
  assert.match(gowaClient, /\/send\/message/);
  assert.match(gowaClient, /\/app\/status/);
  assert.match(gowaClient, /GOWA_BASIC_AUTH/);
  assert.match(gowaClient, /AbortSignal\.timeout\(10_000\)/);
  assert.match(gowaClient, /Authorization: `Basic /);
  assert.doesNotMatch(gowaClient, /NEXT_PUBLIC_GOWA/);
  assert.doesNotMatch(gowaClient, /console\.log/);
});

test("notifikasi otomatis masuk outbox, bukan dikirim langsung", () => {
  assert.match(service, /enqueueWhatsappMessage/);
  assert.match(service, /notifyChallengeViaWhatsapp/);
  assert.match(service, /notifyResultSubmittedViaWhatsapp/);
  // Fungsi notifikasi tidak boleh memanggil pengiriman langsung.
  const notifyBlock = service.slice(service.indexOf("export async function notifyChallengeViaWhatsapp"));
  assert.doesNotMatch(notifyBlock, /sendWhatsappMessage\(/);
});

test("outbox memproses batch kecil, jeda acak, dan sinkron status undangan", () => {
  assert.match(outbox, /claim_whatsapp_outbox/);
  assert.match(outbox, /OUTBOX_BATCH_LIMIT/);
  assert.match(outbox, /randomDelayMs/);
  assert.match(outbox, /match_invitation/);
  assert.match(outbox, /wa_opt_out/);
  assert.match(outbox, /getCreatorRemainingQuota/);
});

test("layanan undangan memakai rentang +/-100 dan mencegah duplikat", () => {
  assert.match(inviteService, /INVITE_RATING_RANGE/);
  assert.match(inviteService, /target - INVITE_RATING_RANGE/);
  assert.match(inviteService, /target \+ INVITE_RATING_RANGE/);
  assert.match(inviteService, /23505/);
  assert.match(inviteService, /requestJoinOpenMatch/);
  assert.match(inviteService, /wa_opt_out/);
});

test("tidak ada kredensial GOWA di komponen klien", async () => {
  const offenders = [];
  for (const { file, source } of await clientFiles()) {
    if (/GOWA_BASIC_AUTH|GOWA_WEBHOOK_SECRET|GOWA_DEVICE_ID/.test(source)) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, []);
});

test("env example mendokumentasikan GOWA tanpa prefix NEXT_PUBLIC", () => {
  assert.match(envExample, /GOWA_ENABLED=false/);
  assert.match(envExample, /GOWA_BASE_URL=https:\/\/gowa-359\.semutssh\.app/);
  assert.match(envExample, /GOWA_BASIC_AUTH=/);
  assert.doesNotMatch(envExample, /NEXT_PUBLIC_GOWA/);
});

test("gateway nonaktif tidak meninggalkan antrean menggantung", () => {
  // Tanpa gateway, enqueue ditolak dengan alasan khusus (bukan kegagalan nomor).
  assert.match(outbox, /getWhatsappProviderKind\(\) === "wame"/);
  assert.match(outbox, /gateway-nonaktif/);
  // Undangan tetap dibuat dan dihitung sebagai "manual" untuk tautan wa.me.
  assert.match(inviteService, /manual \+= 1/);
  assert.match(inviteService, /manual: number/);
  assert.match(inviteService, /provider === "wame"/);
});

test("kegagalan gateway bersifat sementara dan tidak memblokir nomor", () => {
  // Penyedia menandai kegagalan sementara (timeout/5xx/gateway mati).
  assert.match(sender, /retryable\?: boolean/);
  assert.match(sender, /retryable: true/);
  assert.match(gowaClient, /retryable: true/);
  // Outbox tidak menjadikannya gagal permanen sehingga blokir 24 jam tidak aktif.
  assert.match(outbox, /!retryable && row\.attempts >= OUTBOX_MAX_ATTEMPTS/);
  assert.match(outbox, /result\.retryable === true/);
});

test("webhook GOWA mewajibkan secret di produksi", () => {
  assert.match(webhook, /GOWA_WEBHOOK_SECRET/);
  assert.match(webhook, /NODE_ENV !== "production"/);
});
