import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  ADMIN_WHATSAPP_NUMBER,
  LEAGUE_WHATSAPP_GROUP_URL,
  adminWhatsappUrl,
  buildChallengeMessage,
  buildCommunityJoinDecisionMessage,
  buildCommunityJoinRequestMessage,
  buildJoinRequestMessage,
  buildLeagueWelcomeMessage,
  isValidWhatsappNumber,
  normalizeWhatsappNumber,
  whatsappChatUrl,
} from "../../src/lib/notifications/whatsapp-core.mjs";
import {
  parseRegistrationPayload,
  normalizeWhatsapp,
  isValidWhatsapp,
} from "../../src/lib/mysql/competition-registration-core.mjs";
import { normalizeImageUrl } from "../../src/lib/utils/image-url-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const LEAGUE = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("nomor WhatsApp Indonesia dinormalkan ke awalan 62", () => {
  assert.equal(normalizeWhatsappNumber("0812-3456-7890"), "6281234567890");
  assert.equal(normalizeWhatsappNumber("+62 812 3456 7890"), "6281234567890");
  assert.equal(normalizeWhatsappNumber("6281234567890"), "6281234567890");
  assert.equal(normalizeWhatsappNumber("81234567890"), "6281234567890");
  // Salah tulis awalan 620... tetap diperbaiki.
  assert.equal(normalizeWhatsappNumber("6208123456789"), "628123456789");
});

test("nomor tidak masuk akal ditolak, bukan ditebak", () => {
  assert.equal(normalizeWhatsappNumber(""), "");
  assert.equal(normalizeWhatsappNumber(null), "");
  assert.equal(normalizeWhatsappNumber(undefined), "");
  assert.equal(normalizeWhatsappNumber("abc"), "");
  assert.equal(normalizeWhatsappNumber("021-555-1234"), ""); // nomor rumah, bukan seluler
  assert.equal(normalizeWhatsappNumber("62812"), ""); // terlalu pendek
  assert.equal(isValidWhatsappNumber("08123456789"), true);
  assert.equal(isValidWhatsappNumber("12345"), false);
});

test("tautan wa.me memakai nomor yang sudah dinormalkan", () => {
  assert.equal(whatsappChatUrl("0812-3456-7890"), "https://wa.me/6281234567890");
  assert.equal(whatsappChatUrl("tidak-valid"), "");
  const withText = whatsappChatUrl("08123456789", "Halo admin");
  assert.match(withText, /^https:\/\/wa\.me\/628123456789\?text=Halo%20admin$/);
});

test("tombol floating memakai nomor admin yang diminta", () => {
  assert.equal(ADMIN_WHATSAPP_NUMBER, "6285128066022");
  const url = adminWhatsappUrl("Halo Admin MATCHPOIN");
  // wa.me butuh awalan 62 tanpa tanda plus; nomor admin sudah dalam bentuk itu.
  assert.match(url, /^https:\/\/wa\.me\/6285128066022/);
  // Nomor admin bukan seluler 8xx, jadi normalisasi ketat tidak boleh
  // mengosongkannya.
  assert.ok(url.length > "https://wa.me/".length);
});

test("grup WhatsApp liga memakai tautan yang diminta", () => {
  assert.equal(LEAGUE_WHATSAPP_GROUP_URL, "https://chat.whatsapp.com/Lea6qDW5yuNAU5YruHALTV");
});

test("pesan ajakan sparring memuat sparring, jadwal, dan tautan match", () => {
  const message = buildChallengeMessage({
    hostName: "Andi Pratama",
    matchTitle: "Sparring Sabtu Pagi",
    matchDate: "2027-01-09",
    startTime: "07:30:00",
    courtName: "Lapangan Banteng",
    categoryLabel: "Tunggal Putra",
    appUrl: "https://matchpoin.web.id/",
    matchId: "m-123",
    groupUrl: LEAGUE_WHATSAPP_GROUP_URL,
  });

  assert.match(message, /Andi Pratama mengajak Anda sparring/);
  assert.match(message, /Sparring Sabtu Pagi/);
  assert.match(message, /2027-01-09 pukul 07:30/);
  assert.match(message, /Lapangan Banteng/);
  assert.match(message, /https:\/\/matchpoin\.web\.id\/matches\/m-123/);
  assert.match(message, /chat\.whatsapp\.com/);
  // Tanpa garis miring ganda dari appUrl.
  assert.doesNotMatch(message, /matchpoin\.web\.id\/\/matches/);
});

test("pesan permohonan bergabung memuat host, jadwal, dan tautan match", () => {
  const message = buildJoinRequestMessage({
    playerName: "Rizky Tennis",
    matchTitle: "Sparring Sabtu Pagi",
    matchDate: "2027-01-09",
    startTime: "07:30:00",
    courtName: "Lapangan Banteng",
    appUrl: "https://matchpoin.web.id/",
    matchId: "m-123",
  });

  assert.match(message, /Rizky Tennis sudah mengajukan bergabung/);
  assert.match(message, /Sparring Sabtu Pagi/);
  assert.match(message, /2027-01-09 pukul 07:30/);
  assert.match(message, /Lapangan Banteng/);
  assert.match(message, /Mohon konfirmasi/);
  assert.match(message, /https:\/\/matchpoin\.web\.id\/matches\/m-123/);
  assert.doesNotMatch(message, /matchpoin\.web\.id\/\/matches/);

  // Tombol chat memakai nomor host yang dinormalkan ke awalan 62.
  const url = whatsappChatUrl("0812-3456-7890", message);
  assert.match(url, /^https:\/\/wa\.me\/6281234567890\?text=/);
});

test("pesan sambutan liga mengarahkan ke grup", () => {
  const message = buildLeagueWelcomeMessage({
    playerName: "Andi",
    categoryLabel: "Ganda Putra",
    groupUrl: LEAGUE_WHATSAPP_GROUP_URL,
  });
  assert.match(message, /Andi/);
  assert.match(message, /Ganda Putra/);
  assert.match(message, /https:\/\/chat\.whatsapp\.com\/Lea6qDW5yuNAU5YruHALTV/);
});

test("pendaftaran liga menolak tanpa nomor WhatsApp", () => {
  const missing = parseRegistrationPayload({
    tournamentId: LEAGUE,
    eligibilityConfirmed: true,
  });
  assert.equal(missing.ok, false);
  assert.match(missing.message, /WhatsApp wajib/);

  const invalid = parseRegistrationPayload({
    tournamentId: LEAGUE,
    eligibilityConfirmed: true,
    whatsappNumber: "12345",
  });
  assert.equal(invalid.ok, false);
  assert.match(invalid.message, /WhatsApp wajib/);
});

test("pendaftaran liga menyimpan nomor WhatsApp yang sudah dinormalkan", () => {
  const parsed = parseRegistrationPayload({
    tournamentId: LEAGUE,
    eligibilityConfirmed: true,
    whatsappNumber: "0812-3456-7890",
  });
  assert.equal(parsed.ok, true);
  assert.equal(parsed.whatsappNumber, "6281234567890");
  // Modul core dan modul notifikasi harus sepakat soal bentuk nomor.
  assert.equal(normalizeWhatsapp("0812-3456-7890"), normalizeWhatsappNumber("0812-3456-7890"));
  assert.equal(isValidWhatsapp("0812-3456-7890"), true);
});

test("formulir pendaftaran liga mengirim nomor WhatsApp", async () => {
  const league = await read("src/app/tournament/daftar/page.tsx");
  const route = await read("src/app/api/tournaments/register/route.ts");

  assert.match(league, /whatsappNumber/);
  assert.match(league, /isValidWhatsapp\(/);
  assert.match(league, /LEAGUE_WHATSAPP_GROUP_URL/);
  // API menolak payload tanpa nomor dan menyimpannya ke profil.
  assert.match(route, /whatsappNumber/);
  assert.match(route, /from\("users"\)\.update\(\{ phone: whatsappNumber \}\)/);
});

test("halaman turnamen tidak lagi memuat formulir pendaftaran", async () => {
  const tournaments = await read("src/app/tournament/page.tsx");
  // Pendaftaran dipindah ke /tournament/daftar; halaman /tournament hanya informasi.
  assert.doesNotMatch(tournaments, /whatsappNumber/);
  assert.doesNotMatch(tournaments, /Kirim Pendaftaran/);
  assert.doesNotMatch(tournaments, /api\/tournaments\/register/);
});

test("photo bukti memakai URL yang dirapikan sebelum <Image>", () => {
  // getPublicUrl pernah menghasilkan garis miring ganda dan optimizer Next.js
  // menolaknya dengan 400, sehingga pratinjau tampak kosong.
  assert.equal(
    normalizeImageUrl(
      "https://proyek.supabase.co//storage/v1/object/public/match-results/a/b/c.webp"
    ),
    "https://proyek.supabase.co/storage/v1/object/public/match-results/a/b/c.webp"
  );
  assert.equal(
    normalizeImageUrl("https://proyek.supabase.co/storage/v1/object/public/avatars/u/a.webp"),
    "https://proyek.supabase.co/storage/v1/object/public/avatars/u/a.webp"
  );
  assert.equal(normalizeImageUrl(null), "");
  assert.equal(normalizeImageUrl("  "), "");
  // data: dan blob: tidak boleh diubah.
  assert.equal(normalizeImageUrl("data:image/png;base64,AAAA"), "data:image/png;base64,AAAA");
});

test("upload foto bukti memakai route privat dan object key", async () => {
  const upload = await read("src/components/matches/photo-upload.tsx");
  const detail = await read("src/components/matches/match-detail-client.tsx");
  // Foto baru diunggah lewat route server (validasi magic bytes + strip EXIF)
  // dan komponen hanya menyimpan object key, bukan URL publik.
  assert.match(upload, /\/api\/matches\/\$\{matchId\}\/proof/);
  assert.match(upload, /PHOTO_PROOF_MAX_BYTES/);
  assert.match(upload, /compressImage/);
  // Data lama dengan garis miring ganda tetap tampil.
  assert.match(detail, /normalizeImageUrl\(url\)/);
});

test("tombol floating chat admin terpasang di layout", async () => {
  const layout = await read("src/app/layout.tsx");
  const float = await read("src/components/layout/whatsapp-float.tsx");
  const css = await read("src/app/globals.css");
  assert.match(layout, /<WhatsappFloat \/>/);
  assert.match(float, /adminWhatsappUrl\(/);
  // Offset vertikal ditetapkan .fab-wa agar tidak menumpuk FAB chat.
  assert.match(float, /fab-wa fixed right-4/);
  assert.match(css, /\.fab-wa\s*\{[^}]*bottom:/);
});

test("notifikasi WhatsApp dikirim ke lawan saat host menantang", async () => {
  const service = await read("src/lib/services/match-service.ts");
  const whatsapp = await read("src/lib/notifications/whatsapp-service.ts");
  const sender = await read("src/lib/notifications/whatsapp-sender.ts");

  assert.match(service, /notifyChallengedOpponents\(/);
  assert.match(service, /notifyChallengeViaWhatsapp\(/);
  assert.match(service, /buildChallengeMessage\(/);
  // Gateway memakai env, bukan token yang ditulis di kode.
  assert.match(sender, /WHATSAPP_API_URL/);
  assert.match(sender, /WHATSAPP_API_TOKEN/);
  // Notifikasi otomatis masuk outbox; tanpa gateway, pengiriman dilewati.
  assert.match(whatsapp, /enqueueWhatsappMessage/);
  assert.match(whatsapp, /isWhatsappConfigured/);
  assert.match(sender, /reason: "gateway-belum-dikonfigurasi", retryable: true/);
});

test("pesan komunitas memuat nama pemain, komunitas, dan tautan yang benar", () => {
  const request = buildCommunityJoinRequestMessage({
    playerName: "Rizky Tennis",
    communityName: "Makassar Tennis Club",
    appUrl: "https://matchpoin.web.id/",
  });
  assert.match(request, /Rizky Tennis ingin bergabung/);
  assert.match(request, /Makassar Tennis Club/);
  assert.match(request, /https:\/\/matchpoin\.web\.id\/host/);
  assert.doesNotMatch(request, /matchpoin\.web\.id\/\/host/);

  const approved = buildCommunityJoinDecisionMessage({
    playerName: "Rizky Tennis",
    communityName: "Makassar Tennis Club",
    approved: true,
    appUrl: "https://matchpoin.web.id/",
    communityId: "c-123",
  });
  assert.match(approved, /Diterima/);
  assert.match(approved, /telah diterima/);
  assert.match(approved, /https:\/\/matchpoin\.web\.id\/communities\/c-123/);

  const rejected = buildCommunityJoinDecisionMessage({
    playerName: "Rizky Tennis",
    communityName: "Makassar Tennis Club",
    approved: false,
  });
  assert.match(rejected, /Ditolak/);
  assert.match(rejected, /dapat mengajukan lagi/);
});