/**
 * Rentang tanggal untuk pemilih hari di daftar pertandingan (/matches).
 *
 * Pemilih hari selalu dimulai dari hari ini (zona waktu platform) dan bergerak
 * ke depan sejumlah hari tetap. Modul ini murni (tanpa `Date.now()` implisit)
 * supaya batas rentangnya bisa diuji langsung dengan tanggal contoh.
 */

import { dateLabel } from "./home-schedule-core.mjs";

/**
 * Batas atas hari di pemilih tanggal: hari ini + 16 hari ke depan (17 chip).
 * Jumlah chip yang benar-benar tampil mengikuti lebar layar supaya barisnya
 * rata tanpa sisa ruang; server tetap memuat seluruh jendela ini.
 */
export const MATCH_LIST_WINDOW_DAYS = 17;

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Menambah (atau mengurangi) hari pada tanggal `YYYY-MM-DD`.
 *
 * Perhitungan memakai UTC agar pergeseran zona waktu atau DST tidak pernah
 * mengubah tanggal kalender. Mengembalikan `null` bila input tidak valid.
 */
export function addDaysToDate(value, days) {
  const match = DATE_PATTERN.exec(String(value ?? "").trim());
  if (!match) return null;
  const offset = Number(days);
  if (!Number.isFinite(offset)) return null;

  const base = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const shifted = new Date(base + Math.round(offset) * DAY_MS);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const day = String(shifted.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Deretan hari untuk pemilih tanggal: hari ini lebih dulu, lalu hari-hari
 * berikutnya. `isToday` menandai chip pertama agar UI bisa menyorotnya.
 */
export function buildDateStrip(today, { days = MATCH_LIST_WINDOW_DAYS } = {}) {
  const count = Math.round(Number(days));
  if (!Number.isFinite(count) || count < 1) return [];

  const strip = [];
  for (let index = 0; index < count; index += 1) {
    const date = addDaysToDate(today, index);
    if (!date) return [];
    const label = dateLabel(date);
    if (!label) return [];
    strip.push({
      date,
      weekday: label.weekday,
      day: label.day,
      month: label.month,
      isToday: index === 0,
    });
  }
  return strip;
}

/**
 * Hari terakhir jendela daftar pertandingan (hari ini + 16 hari).
 */
export function matchListEndDate(today) {
  return addDaysToDate(today, MATCH_LIST_WINDOW_DAYS - 1);
}
