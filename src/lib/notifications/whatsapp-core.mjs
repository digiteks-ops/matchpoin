// Aturan nomor WhatsApp dan isi pesan — modul murni supaya bisa diuji tanpa
// jaringan (`npm run test:unit`). Pengiriman sebenarnya ada di
// `whatsapp-service.ts`.

/**
 * Kontak admin MATCHPOIN untuk tombol floating "Chat Admin".
 *
 * Dapat diganti lewat `NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER` (nomor publik, aman
 * untuk klien); nilai bawaan adalah nomor resmi yang sudah dipakai.
 */
export const ADMIN_WHATSAPP_NUMBER =
  normalizeWhatsappContact(process.env.NEXT_PUBLIC_ADMIN_WHATSAPP_NUMBER ?? "") ||
  "6285128066022";

/** Jeda acak antar pesan outbox (ms) agar nomor tidak diblokir WhatsApp. */
export const OUTBOX_DELAY_MIN_MS = 3000;
export const OUTBOX_DELAY_MAX_MS = 8000;
/** Jumlah pesan maksimum per pemanggilan processOutbox (batas waktu serverless). */
export const OUTBOX_BATCH_LIMIT = 5;
/** Percobaan maksimum sebelum baris outbox ditandai gagal permanen. */
export const OUTBOX_MAX_ATTEMPTS = 3;
/** Batas pengiriman WhatsApp per pembuat per hari. */
export const WA_MAX_PER_CREATOR_PER_DAY = 30;
/** Batas pengiriman WhatsApp global per jam. */
export const WA_MAX_GLOBAL_PER_HOUR = 60;
/** Nomor berhenti dikirimi setelah sekian kegagalan berturut-turut. */
export const WA_MAX_FAILURES_PER_NUMBER = 3;
/** Rentang rating undangan: target +/- 100 (inklusif). */
export const INVITE_RATING_RANGE = 100;
/**
 * Skala MPR bersama — satu sumber kebenaran ada di `mpr-core.mjs` (Phase 2
 * audit). Diekspor ulang di sini agar import lama (`whatsapp-core`) tetap
 * valid tanpa duplikasi angka.
 */
export { MPR_MIN, MPR_MAX } from "../rating/mpr-core.mjs";
/** Jumlah undangan maksimum dalam satu klik kirim (menjaga batas waktu server). */
export const MAX_INVITES_PER_SEND = 50;

/** Grup WhatsApp resmi Liga Tennis Season 1 Makassar; pendaftar otomatis diarahkan ke sini. */
export const LEAGUE_WHATSAPP_GROUP_URL = "https://chat.whatsapp.com/Lea6qDW5yuNAU5YruHALTV";

/** Angka yang dianggap panjang nomor seluler Indonesia setelah awalan 62. */
const ID_MOBILE_PATTERN = /^62(8[1-9][0-9]{6,11})$/;

/**
 * Menormalkan nomor WhatsApp Indonesia ke bentuk `628xxxxxxxxx`.
 *
 * Menerima input yang lazim ditulis pengguna: `0812-3456-7890`,
 * `+62 812 3456 7890`, `62812 3456 7890`, atau `8123456789`. Mengembalikan
 * string kosong bila nomornya tidak masuk akal, supaya pemanggil bisa
 * membedakan "kosong" dari "sudah sah".
 */
export function normalizeWhatsappNumber(input) {
  if (typeof input !== "string") return "";
  const digits = input.replace(/[^0-9]/g, "");
  if (!digits) return "";

  let normalized = digits;
  if (normalized.startsWith("0")) {
    // 0812... -> 62812...
    normalized = `62${normalized.slice(1)}`;
  } else if (normalized.startsWith("8")) {
    // 812... -> 62812...
    normalized = `62${normalized}`;
  } else if (normalized.startsWith("620")) {
    // 620812... (salah tulis awalan) -> 62812...
    normalized = `62${normalized.slice(3)}`;
  }

  return ID_MOBILE_PATTERN.test(normalized) ? normalized : "";
}

/**
 * Sama seperti `normalizeWhatsappNumber`, tetapi menerima nomor apa pun yang
 * sudah berawalan `62` — bukan hanya seluler `8xx`.
 *
 * Dipakai untuk nomor kontak resmi (admin) yang bisa berupa nomor fixed line,
 * sehingga validasi seluler yang ketat justru akan mengosongkannya.
 */
export function normalizeWhatsappContact(input) {
  if (typeof input !== "string") return "";
  const digits = input.replace(/[^0-9]/g, "");
  if (!digits) return "";
  const normalized = digits.startsWith("0")
    ? `62${digits.slice(1)}`
    : digits.startsWith("62")
    ? digits
    : `62${digits}`;
  // Minimal 8 digit total: cukup untuk menolak potongan nomor yang tidak lengkap.
  return /^62[0-9]{6,14}$/.test(normalized) ? normalized : "";
}

/** True bila `input` adalah nomor WhatsApp Indonesia yang sah. */
export function isValidWhatsappNumber(input) {
  return normalizeWhatsappNumber(input) !== "";
}

/** JID WhatsApp yang dipakai GOWA: `62812...@s.whatsapp.net`. */
export function toWhatsappJid(input) {
  const normalized = normalizeWhatsappNumber(input);
  return normalized ? `${normalized}@s.whatsapp.net` : "";
}

/**
 * Tampilan nomor yang disamarkan untuk UI/log, mis. `0812****345`.
 * Tidak pernah mengembalikan nomor lengkap.
 */
export function maskWhatsappNumber(input) {
  const normalized = normalizeWhatsappNumber(input);
  if (!normalized) return "";
  const local = `0${normalized.slice(2)}`;
  if (local.length <= 7) return `${local.slice(0, 2)}****`;
  return `${local.slice(0, 4)}****${local.slice(-3)}`;
}

/** True bila teks masuk adalah perintah berhenti (BERHENTI/STOP). */
export function isWhatsappStopCommand(text) {
  if (typeof text !== "string") return false;
  const normalized = text.trim().toUpperCase();
  return normalized === "BERHENTI" || normalized === "STOP";
}

/** Tautan chat langsung ke sebuah nomor (`https://wa.me/62812...`). */
export function whatsappChatUrl(number, message) {
  const normalized = normalizeWhatsappNumber(number);
  if (!normalized) return "";
  const base = `https://wa.me/${normalized}`;
  const text = typeof message === "string" ? message.trim() : "";
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/**
 * Tautan chat ke kontak resmi. Memakai validasi longgar supaya nomor admin
 * (yang bukan seluler) tetap bisa dihubungi.
 */
export function whatsappContactUrl(number, message) {
  const normalized = normalizeWhatsappContact(number);
  if (!normalized) return "";
  const base = `https://wa.me/${normalized}`;
  const text = typeof message === "string" ? message.trim() : "";
  return text ? `${base}?text=${encodeURIComponent(text)}` : base;
}

/** Tautan tombol floating ke admin. */
export function adminWhatsappUrl(message) {
  return whatsappContactUrl(ADMIN_WHATSAPP_NUMBER, message);
}

/**
 * Pesan ajakan sparring yang dikirim ke sparring lewat WhatsApp.
 * Dijaga tetap pendek: satu paragraf pembuka, detail pertandingan, lalu tautan.
 */
export function buildChallengeMessage({
  hostName,
  matchTitle,
  matchDate,
  startTime,
  courtName,
  categoryLabel,
  appUrl,
  matchId,
  groupUrl,
}) {
  const lines = [];
  lines.push(`*MATCHPOIN* — Undangan Sparring`);
  lines.push("");
  lines.push(`${hostName || "Seorang pemain"} mengajak Anda sparring.`);
  lines.push("");
  if (matchTitle) lines.push(`Pertandingan: ${matchTitle}`);
  if (categoryLabel) lines.push(`Kategori: ${categoryLabel}`);
  if (matchDate) {
    const date = String(matchDate).slice(0, 10);
    lines.push(`Tanggal: ${date}${startTime ? ` pukul ${String(startTime).slice(0, 5)}` : ""}`);
  }
  if (courtName) lines.push(`Lapangan: ${courtName}`);
  lines.push("");
  if (appUrl && matchId) {
    lines.push(`Terima atau tolak ajakan sparring di: ${appUrl.replace(/\/$/, "")}/matches/${matchId}`);
  } else if (appUrl) {
    lines.push(`Buka MATCHPOIN: ${appUrl.replace(/\/$/, "")}`);
  }
  if (groupUrl) {
    lines.push("");
    lines.push(`Grup WhatsApp komunitas: ${groupUrl}`);
  }
  return lines.join("\n");
}

/**
 * Pesan konfirmasi untuk host setelah pemain mengajukan slot pada pertandingan
 * terbuka. Dipakai tombol "Chat WhatsApp Host" di halaman detail pertandingan.
 */
export function buildJoinRequestMessage({
  playerName,
  matchTitle,
  matchDate,
  startTime,
  courtName,
  appUrl,
  matchId,
}) {
  const lines = [];
  lines.push(`*MATCHPOIN* — Permohonan Bergabung`);
  lines.push("");
  lines.push(
    `Halo Host, saya ${playerName || "seorang pemain"} sudah mengajukan bergabung pada pertandingan berikut.`
  );
  lines.push("");
  if (matchTitle) lines.push(`Pertandingan: ${matchTitle}`);
  if (matchDate) {
    const date = String(matchDate).slice(0, 10);
    lines.push(`Tanggal: ${date}${startTime ? ` pukul ${String(startTime).slice(0, 5)}` : ""}`);
  }
  if (courtName) lines.push(`Lapangan: ${courtName}`);
  lines.push("");
  lines.push("Mohon konfirmasi permohonan saya. Terima kasih.");
  if (appUrl && matchId) {
    lines.push("");
    lines.push(`Detail pertandingan: ${appUrl.replace(/\/$/, "")}/matches/${matchId}`);
  }
  return lines.join("\n");
}

/**
 * Pesan penutup pendaftaran liga: mengingatkan nomor yang dipakai dan
 * memberikan tautan grup agar pemain langsung bergabung.
 */
export function buildLeagueWelcomeMessage({ playerName, categoryLabel, groupUrl }) {
  const lines = [];
  lines.push(`*MATCHPOIN* — Pendaftaran Turnamen Diterima`);
  lines.push("");
  lines.push(
    `Halo ${playerName || "Pemain"}, pendaftaran ${categoryLabel || "turnamen"} Anda sudah kami terima.`
  );
  lines.push("Pendaftaran akan ditinjau Super Admin. Statusnya bisa dilihat di halaman Turnamen.");
  lines.push("");
  if (groupUrl) {
    lines.push("Gabung grup WhatsApp Turnamen Tennis Season 1 Makassar untuk info jadwal dan lawan:");
    lines.push(groupUrl);
  }
  return lines.join("\n");
}

/**
 * Pesan ke host saat ada pemain mengajukan bergabung ke komunitas.
 * Dipakai notifikasi WhatsApp otomatis (bila gateway dikonfigurasi).
 */
export function buildCommunityJoinRequestMessage({
  playerName,
  communityName,
  appUrl,
}) {
  const lines = [];
  lines.push(`*MATCHPOIN* — Permintaan Bergabung Komunitas`);
  lines.push("");
  lines.push(
    `Halo Host, ${playerName || "seorang pemain"} ingin bergabung dengan komunitas *${communityName || "Anda"}*.`
  );
  lines.push("Buka dasbor host untuk menerima atau menolak permintaan ini.");
  if (appUrl) {
    lines.push("");
    lines.push(`Dasbor host: ${appUrl.replace(/\/$/, "")}/host`);
  }
  return lines.join("\n");
}

/**
 * Pesan ke pemain setelah host menerima atau menolak permintaan bergabung.
 */
export function buildCommunityJoinDecisionMessage({
  playerName,
  communityName,
  approved,
  appUrl,
  communityId,
}) {
  const name = communityName || "komunitas";
  const lines = [];
  lines.push(
    approved
      ? `*MATCHPOIN* — Permintaan Bergabung Diterima`
      : `*MATCHPOIN* — Permintaan Bergabung Ditolak`
  );
  lines.push("");
  lines.push(
    approved
      ? `Halo ${playerName || "Pemain"}, permintaan Anda bergabung dengan *${name}* telah diterima.`
      : `Halo ${playerName || "Pemain"}, permintaan Anda bergabung dengan *${name}* ditolak. Anda dapat mengajukan lagi kapan saja.`
  );
  if (appUrl && communityId) {
    lines.push("");
    lines.push(
      `Lihat komunitas: ${appUrl.replace(/\/$/, "")}/communities/${communityId}`
    );
  }
  return lines.join("\n");
}
/**
 * Pesan undangan bermain dari pembuat pertandingan (host atau pemain biasa).
 * Dipakai untuk undangan berdasarkan rating. Tanpa emoji berlebihan dan
 * selalu diakhiri petunjuk berhenti agar penerima bisa opt-out.
 */
export function buildMatchInvitationMessage({
  inviterName,
  matchTitle,
  matchDate,
  startTime,
  courtName,
  appUrl,
  invitationId,
}) {
  const lines = [];
  lines.push(`*MATCHPOIN* — Undangan Bermain`);
  lines.push("");
  lines.push(
    `${inviterName || "Seorang pemain"} mengundang Anda bergabung ke pertandingan berikut.`
  );
  lines.push("");
  if (matchTitle) lines.push(`Pertandingan: ${matchTitle}`);
  if (matchDate) {
    const date = String(matchDate).slice(0, 10);
    lines.push(`Tanggal: ${date}${startTime ? ` pukul ${String(startTime).slice(0, 5)}` : ""}`);
  }
  if (courtName) lines.push(`Lapangan: ${courtName}`);
  lines.push("");
  if (appUrl && invitationId) {
    lines.push(
      `Terima atau tolak undangan di: ${appUrl.replace(/\/$/, "")}/undangan/${invitationId}`
    );
  } else if (appUrl) {
    lines.push(`Buka MATCHPOIN: ${appUrl.replace(/\/$/, "")}`);
  }
  lines.push("");
  lines.push("Balas BERHENTI untuk tidak menerima undangan lagi.");
  return lines.join("\n");
}

/**
 * Pesan ke lawan bahwa hasil pertandingan sudah dikirim dan menunggu
 * konfirmasi/sanggahan dalam 24 jam.
 */
export function buildResultSubmittedWhatsappMessage({
  matchTitle,
  appUrl,
  matchId,
}) {
  const lines = [];
  lines.push(`*MATCHPOIN* — Hasil Pertandingan Dikirim`);
  lines.push("");
  lines.push(
    `Hasil "${matchTitle || "Pertandingan"}" sudah dikirim. Konfirmasi atau sanggah dalam 24 jam.`
  );
  if (appUrl && matchId) {
    lines.push("");
    lines.push(`Lihat hasil: ${appUrl.replace(/\/$/, "")}/matches/${matchId}`);
  }
  lines.push("");
  lines.push("Balas BERHENTI untuk tidak menerima notifikasi lagi.");
  return lines.join("\n");
}
