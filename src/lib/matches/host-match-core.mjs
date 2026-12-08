/**
 * Aturan pembuatan pertandingan oleh host (Phase 2).
 *
 * Modul murni tanpa akses database supaya mudah diuji: validasi pilihan host,
 * pembuatan jadwal berulang, penyaringan kandidat sparring ("Carikan Sparring"),
 * dan aturan peran host.
 */

import { MPR_MIN, MPR_MAX } from "../rating/mpr-core.mjs";

export const MATCH_KINDS = ["single", "double", "coaching"];
export const MATCH_GENDERS = ["male", "female", "mixed", "any"];
export const HOST_ROLES = ["host_and_play", "host_only"];
// Format pertandingan: `mexicano` membuka rotasi pemain, sehingga host boleh
// membuka slot sebanyak apa pun di atas jumlah pemain inti.
export const MATCH_FORMATS = ["standard", "mexicano"];

// Nilai lama dari kebijakan kapasitas. Tidak lagi dipakai untuk membatasi slot;
// disimpan bersama `maxOpenSlotsForKind` agar pemanggil lama tetap kompatibel.
export const MAX_MATCH_PLAYERS = 16;

/** Jumlah pemain inti per jenis pertandingan (coaching: 1 pemain). */
export function logicalPlayersForKind(kind) {
  return kind === "double" ? 4 : kind === "coaching" ? 1 : 2;
}

/**
 * Jumlah pemain minimum yang harus terisi agar pertandingan bisa dimainkan.
 * Tidak ada batas maksimum: sisa pemain ikut rotasi (mexicano).
 */
export function minimumPlayersForKind(kind) {
  return logicalPlayersForKind(kind);
}

/** Slot sparring bawaan untuk jenis dan peran host ini. */
export function defaultOpenSlotsForKind(kind, hostRole) {
  if (kind === "coaching") return 1;
  const players = logicalPlayersForKind(kind);
  return hostRole === "host_only" ? players : players - 1;
}

/** Slot minimum yang harus dibuka host agar pemain inti terpenuhi. */
export function minOpenSlotsForKind(kind, hostRole) {
  if (kind === "coaching") return 1;
  const hostRows = hostRole === "host_only" ? 0 : 1;
  return Math.max(1, minimumPlayersForKind(kind) - hostRows);
}

/**
 * Nilai bantu lama untuk batas slot berbasis kapasitas 16 pemain. Validasi
 * pembuatan pertandingan tidak lagi memakai angka ini karena host bebas membuka
 * slot; fungsi dipertahankan untuk kompatibilitas pemanggil/tests lama.
 */
export function maxOpenSlotsForKind(kind, hostRole) {
  const hostRows = kind === "coaching" || hostRole === "host_only" ? 0 : 1;
  return Math.max(1, MAX_MATCH_PLAYERS - hostRows);
}

export function normalizeMatchFormat(value) {
  return MATCH_FORMATS.includes(value) ? value : "standard";
}

function toInt(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : null;
}

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

export class HostMatchError extends Error {
  constructor(message) {
    super(message);
    this.name = "HostMatchError";
  }
}

/** Batas hari pengulangan: angka 1 (Senin) sampai 7 (Minggu). */
export function normalizeDaysOfWeek(value) {
  const list = Array.isArray(value) ? value : [];
  const days = new Set();
  for (const item of list) {
    const day = toInt(item);
    if (day === null || day < 1 || day > 7) continue;
    days.add(day);
  }
  return Array.from(days).sort((a, b) => a - b);
}

/** Validasi pilihan host; hasilnya siap dipakai lapisan data. */
export function validateHostMatchOptions(input) {
  const options = input ?? {};

  const kind = cleanText(options.matchKind) || "single";
  if (!MATCH_KINDS.includes(kind)) {
    throw new HostMatchError("Jenis pertandingan tidak valid.");
  }

  const gender = cleanText(options.gender) || "any";
  if (!MATCH_GENDERS.includes(gender)) {
    throw new HostMatchError("Batas gender pertandingan tidak valid.");
  }

  const requestedHostRole = cleanText(options.hostRole);
  if (requestedHostRole && !HOST_ROLES.includes(requestedHostRole)) {
    throw new HostMatchError("Peran host tidak valid.");
  }
  // Sesi coaching selalu dijalankan host sebagai pelatih, bukan sebagai pemain.
  const hostRole =
    kind === "coaching" ? "host_only" : requestedHostRole || "host_and_play";

  const minRating = options.minRating === undefined || options.minRating === null || options.minRating === ""
    ? null
    : toInt(options.minRating);
  const maxRating = options.maxRating === undefined || options.maxRating === null || options.maxRating === ""
    ? null
    : toInt(options.maxRating);

  if (minRating !== null && (minRating < MPR_MIN || minRating > MPR_MAX)) {
    throw new HostMatchError("Rekomendasi MPR minimum harus antara 0 dan 4.999.");
  }
  if (maxRating !== null && (maxRating < MPR_MIN || maxRating > MPR_MAX)) {
    throw new HostMatchError("Rekomendasi MPR maksimum harus antara 0 dan 4.999.");
  }
  if (minRating !== null && maxRating !== null && minRating > maxRating) {
    throw new HostMatchError("Rekomendasi MPR minimum tidak boleh lebih besar dari maksimum.");
  }

  const openSlotsRaw = toInt(options.openSlots);
  // Mode Fix Partner: host mengunci beberapa pasangan pemain. Setiap pemain
  // terkunci mengurangi jumlah slot yang masih harus dibuka.
  const fixedPartner =
    options.fixedPartner === true && kind === "double" && hostRole === "host_and_play";
  const hostRows = kind === "coaching" || hostRole === "host_only" ? 0 : 1;
  const lockedRows =
    hostRows + (fixedPartner ? 1 : 0) + Math.max(0, toInt(options.lockedPlayerCount) ?? 0);
  // Tidak ada batas maksimum slot: host bebas membuka slot sebanyak yang
  // dibutuhkan (format mexicano merotasi pemain). Yang dijaga hanya minimum
  // pemain inti agar pertandingan bisa dimainkan.
  const minSlots = Math.max(0, minimumPlayersForKind(kind) - lockedRows);
  const openSlots =
    openSlotsRaw !== null && openSlotsRaw >= 0
      ? Math.max(openSlotsRaw, minSlots)
      : Math.max(defaultOpenSlotsForKind(kind, hostRole), minSlots);

  // Lebih dari 4 pemain tidak lagi cocok untuk format standar: rotasi
  // Mexicano dipakai otomatis supaya semua pemain kebagian bermain. Aturan ini
  // diulang di server agar klien lama / permintaan langsung tetap konsisten.
  const totalPlayers = lockedRows + openSlots;
  const format =
    totalPlayers > 4 ? "mexicano" : normalizeMatchFormat(cleanText(options.format));

  const repeat = normalizeRepeatOptions(options);

  return {
    matchKind: kind,
    gender,
    hostRole,
    format,
    minRating,
    maxRating,
    openSlots,
    isPrivate: options.isPrivate === true,
    matchFinder: options.matchFinder === true,
    repeat,
  };
}

/** Normalisasi aturan pengulangan: hari tertentu atau mingguan. */
export function normalizeRepeatOptions(value) {
  const repeat = value ?? {};
  const weekly = repeat.weekly === true;
  const daysOfWeek = normalizeDaysOfWeek(repeat.daysOfWeek);
  const occurrences = Math.min(Math.max(toInt(repeat.occurrences) ?? 1, 1), 52);

  if (!weekly && daysOfWeek.length === 0) {
    return { weekly: false, daysOfWeek: [], occurrences: 1 };
  }

  return { weekly, daysOfWeek: weekly ? [] : daysOfWeek, occurrences };
}

/** Ubah YYYY-MM-DD menjadi Date UTC (aman dari pergeseran zona waktu). */
function parseIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatIsoDate(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Tanggal pertandingan yang harus dibuat.
 * - Tanpa pengulangan: satu tanggal.
 * - `daysOfWeek`: tanggal pertama sampai `occurrences` kemunculan pada hari
 *   tersebut (hitungan minggu tidak dibatasi).
 * - `weekly`: tanggal pertama ditambah 7 hari sebanyak `occurrences` kali.
 */
export function buildMatchDates(startDate, repeat) {
  const start = parseIsoDate(startDate);
  if (!start) throw new HostMatchError("Tanggal pertandingan tidak valid.");

  const options = normalizeRepeatOptions(repeat);
  if (options.occurrences <= 1) return [formatIsoDate(start)];

  const dates = [];
  if (options.weekly) {
    for (let index = 0; index < options.occurrences; index += 1) {
      const next = new Date(start.getTime() + index * 7 * 24 * 60 * 60 * 1000);
      dates.push(formatIsoDate(next));
    }
    return dates;
  }

  // Hari tertentu: JS memakai 0=Minggu..6=Sabtu, input memakai 1=Senin..7=Minggu.
  const jsDays = new Set(options.daysOfWeek.map((day) => day % 7));
  const cursor = new Date(start.getTime());
  // Batas aman: 52 kemunculan pada satu hari per minggu tidak lebih dari 1 tahun.
  for (let guard = 0; guard < 400 && dates.length < options.occurrences; guard += 1) {
    if (jsDays.has(cursor.getUTCDay())) {
      dates.push(formatIsoDate(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  // Tanggal awal selalu ikut dibuat supaya host tidak kehilangan jadwal pertama.
  if (dates.length > 0 && dates[0] !== formatIsoDate(start)) {
    dates.unshift(formatIsoDate(start));
    dates.length = Math.min(dates.length, options.occurrences);
  }
  return dates;
}

/** Apakah pemain memenuhi batas gender pertandingan? */
export function matchesGender(gender, playerGender) {
  if (!gender || gender === "any" || gender === "mixed") return true;
  const value = typeof playerGender === "string" ? playerGender.trim().toLowerCase() : "";
  if (!value) return false;
  if (gender === "male") return value === "male";
  if (gender === "female") return value === "female";
  return true;
}

/**
 * Pilih kandidat sparring untuk "Carikan Sparring".
 * Kandidat adalah pemain yang ratingnya di dalam rentang pertandingan, gender
 * sesuai, bukan host, dan belum menjadi peserta pertandingan.
 */
export function pickMatchFinderCandidates(players, options) {
  const input = options ?? {};
  const minRating = toInt(input.minRating);
  const maxRating = toInt(input.maxRating);
  const excludeIds = new Set(Array.isArray(input.excludeUserIds) ? input.excludeUserIds : []);
  const limit = Math.min(Math.max(toInt(input.limit) ?? 20, 1), 50);
  const gender = cleanText(input.gender) || "any";
  const list = Array.isArray(players) ? players : [];

  const candidates = [];
  for (const player of list) {
    const userId = cleanText(player?.userId ?? player?.user_id);
    if (!userId || excludeIds.has(userId)) continue;

    const rating = toInt(player?.rating ?? player?.current_rating);
    if (rating === null) continue;
    if (minRating !== null && rating < minRating) continue;
    if (maxRating !== null && rating > maxRating) continue;

    const playerGender = player?.gender;
    if (!matchesGender(gender, playerGender)) continue;

    candidates.push({
      userId,
      displayName: cleanText(player?.displayName ?? player?.display_name) || "Pemain",
      rating,
      gender: typeof playerGender === "string" ? playerGender : null,
    });
  }

  // Rating paling dekat dengan titik tengah rentang diundang lebih dulu.
  const midpoint =
    minRating !== null && maxRating !== null
      ? (minRating + maxRating) / 2
      : minRating ?? maxRating ?? 0;
  candidates.sort(
    (a, b) =>
      Math.abs(a.rating - midpoint) - Math.abs(b.rating - midpoint) ||
      a.displayName.localeCompare(b.displayName)
  );

  return candidates.slice(0, limit);
}
