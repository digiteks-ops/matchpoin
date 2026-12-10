/**
 * Aturan edit pertandingan setelah dibuat (Phase 2).
 *
 * Modul murni tanpa akses database supaya dapat diuji lewat `node --test`,
 * sama seperti `host-match-core.mjs` (aturan saat membuat) dan
 * `challenge-core.mjs` (aturan alur tantangan). Hanya aturan yang tidak
 * bergantung pada baris pertandingan yang berada di sini: normalisasi nilai,
 * batas jadwal, rentang MPR, dan status yang boleh diedit. Aturan kapasitas
 * dan roster tetap divalidasi di `match-service.ts` karena membutuhkan data
 * peserta aktif.
 */

import { MPR_MIN, MPR_MAX } from "../rating/mpr-core.mjs";

/** Status pertandingan yang masih boleh diubah penyelenggara. */
export const EDITABLE_MATCH_STATUSES = ["open", "full"];

/** Batas judul pertandingan, sama seperti saat dibuat. */
export const MATCH_TITLE_MIN = 3;
export const MATCH_TITLE_MAX = 100;

/** Durasi pertandingan yang masih masuk akal setelah diedit (30 menit – 12 jam). */
export const MATCH_MIN_DURATION_MINUTES = 30;
export const MATCH_MAX_DURATION_MINUTES = 12 * 60;

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function toInt(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.trunc(number) : null;
}

/** Kelas error khusus agar pemanggil dapat membedakan salah validasi dari error DB. */
export class MatchSettingsError extends Error {
  constructor(message) {
    super(message);
    this.name = "MatchSettingsError";
  }
}

/** Apakah status pertandingan masih boleh diedit host? */
export function isEditableMatchStatus(status) {
  return EDITABLE_MATCH_STATUSES.includes(status);
}

/** Menit sejak tengah malam dari nilai HH:mm[:ss]; null bila tidak valid. */
function minutesOfDay(time) {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Normalisasi rentang MPR yang direkomendasikan saat mengedit.
 * Nilai kosong/null berarti rentang tidak dibatasi; minimum tidak boleh
 * melebihi maksimum. Menghasilkan `min`/`max` angka (0 bila tidak dibatasi)
 * karena `metadata.min_rating`/`max_rating` selalu berupa angka.
 */
export function normalizeSettingsRatingRange(minRating, maxRating) {
  const min =
    minRating === undefined || minRating === null || minRating === "" ? null : toInt(minRating);
  const max =
    maxRating === undefined || maxRating === null || maxRating === "" ? null : toInt(maxRating);

  if (min !== null && (min < MPR_MIN || min > MPR_MAX)) {
    throw new MatchSettingsError("Rekomendasi MPR minimum harus antara 0 dan 4.999.");
  }
  if (max !== null && (max < MPR_MIN || max > MPR_MAX)) {
    throw new MatchSettingsError("Rekomendasi MPR maksimum harus antara 0 dan 4.999.");
  }
  if (min !== null && max !== null && min > max) {
    throw new MatchSettingsError("Rekomendasi MPR minimum tidak boleh lebih besar dari maksimum.");
  }

  return { min: min ?? 0, max: max ?? MPR_MAX };
}

/**
 * Normalisasi jadwal pertandingan yang sedang diedit.
 *
 * Aturannya sama persis dengan `createOpenMatch`: tanggal YYYY-MM-DD, jam
 * HH:mm[:ss], jam selesai setelah jam mulai, durasi 30 menit sampai 12 jam,
 * dan jadwal tidak boleh berada di masa lalu. Hasilnya siap ditulis ke kolom
 * `matches` (`match_date`, `start_time`, `duration_minutes`) beserta `end_time`
 * untuk `metadata.end_time`.
 */
export function normalizeSettingsSchedule({ matchDate, startTime, endTime, now }) {
  const date = cleanText(matchDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new MatchSettingsError("Tanggal pertandingan tidak valid.");
  }

  const rawStart = cleanText(startTime);
  const start = /^\d{2}:\d{2}$/.test(rawStart) ? `${rawStart}:00` : rawStart;
  if (!/^\d{2}:\d{2}:\d{2}$/.test(start)) {
    throw new MatchSettingsError("Jam mulai tidak valid.");
  }

  const rawEnd = cleanText(endTime);
  const end = /^\d{2}:\d{2}$/.test(rawEnd) ? `${rawEnd}:00` : rawEnd;
  if (!/^\d{2}:\d{2}:\d{2}$/.test(end)) {
    throw new MatchSettingsError("Jam selesai tidak valid.");
  }

  const startMinutes = minutesOfDay(start);
  const endMinutes = minutesOfDay(end);
  if (startMinutes === null || endMinutes === null) {
    throw new MatchSettingsError("Jam pertandingan tidak valid.");
  }
  if (endMinutes <= startMinutes) {
    throw new MatchSettingsError("Jam selesai harus setelah jam mulai.");
  }

  const duration = endMinutes - startMinutes;
  if (duration < MATCH_MIN_DURATION_MINUTES) {
    throw new MatchSettingsError("Durasi pertandingan minimal 30 menit.");
  }
  if (duration > MATCH_MAX_DURATION_MINUTES) {
    throw new MatchSettingsError("Durasi pertandingan maksimal 12 jam.");
  }

  const startsAt = new Date(`${date}T${start}${"+08:00"}`);
  if (Number.isNaN(startsAt.getTime())) {
    throw new MatchSettingsError("Jadwal pertandingan tidak valid.");
  }
  const reference = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  if (startsAt.getTime() < reference.getTime()) {
    throw new MatchSettingsError("Jadwal pertandingan harus di waktu yang akan datang.");
  }

  return {
    matchDate: date,
    startTime: start,
    endTime: end,
    durationMinutes: duration,
  };
}

/**
 * Hitung kapasitas (`matches.max_players`) dan slot terbuka
 * (`metadata.open_slots`) setelah host mengubah pengaturan pertandingan.
 *
 * Jumlah pemain ditentukan host. Kapasitas tidak boleh turun di bawah peserta
 * yang sudah menempati slot — host, pemain terkonfirmasi, dan undangan yang
 * masih berlaku — agar tidak ada pemain yang tiba-tiba kehilangan slot.
 * Permohonan yang masih menunggu persetujuan tidak menempati slot, jadi tidak
 * ikut menahan kapasitas. Data yang dipakai selalu dari baris peserta, bukan
 * kiriman klien.
 */
export function resolveSettingsCapacity({
  requestedOpenSlots,
  reservedRowCount,
  hostRowCount,
  minimumPlayers,
  logicalPlayers,
}) {
  const reserved = Math.max(0, toInt(reservedRowCount) ?? 0);
  const hostRows = Math.max(0, toInt(hostRowCount) ?? 0);
  const minimum = Math.max(1, toInt(minimumPlayers) ?? 1);
  const logical = Math.max(1, toInt(logicalPlayers) ?? minimum);

  const requested = toInt(requestedOpenSlots);
  const slots =
    requested !== null && requested >= 0
      ? Math.max(0, requested)
      : Math.max(1, minimum - hostRows);

  // Kapasitas minimum: baris peserta yang sudah menempati slot dan jumlah
  // pemain inti pertandingan. `logical` sudah memuat host (tunggal 2, ganda 4),
  // jadi host tidak boleh ditambahkan lagi ke lantai kapasitas.
  const capacityFloor = Math.max(reserved, logical);
  const capacity = Math.max(capacityFloor, hostRows + slots);
  const openSlots = Math.max(1, capacity - hostRows);

  return { capacity, openSlots };
}