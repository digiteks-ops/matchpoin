/**
 * Menyusun baris kartu "Jadwal Pertandingan Terdekat" di beranda dari jadwal
 * pertandingan yang benar-benar dibuat pemain lain (match open/full mendatang).
 *
 * Modul ini murni: tanpa akses jaringan, tanpa tanggal "sekarang" implisit,
 * sehingga hasilnya bisa diuji langsung dengan data contoh.
 */

// Pertandingan seed/uji (metadata.seed = "dummy") tidak ditampilkan di beranda;
// aturan yang sama dengan daftar pertandingan tersedia (listing-core).
import { isSeedMatch } from "./listing-core.mjs";
import { formatRatingValue } from "../players/player-name-core.mjs";

const CATEGORY_LABELS = {
  mens_singles: "Tunggal Putra",
  womens_singles: "Tunggal Putri",
  mens_doubles: "Ganda Putra",
  womens_doubles: "Ganda Putri",
  mixed_doubles: "Ganda Campuran",
};

const MONTHS_SHORT = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
];

const WEEKDAYS_SHORT = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

/** Status peserta yang masih dihitung sebagai bagian dari susunan laga. */
const ACTIVE_PARTICIPANT_STATUSES = new Set(["confirmed", "pending", "invited"]);

function asObject(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function text(value) {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function integer(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(parsed) : null;
}

/**
 * "16:00:00" -> "16.00" (gaya jam Indonesia), atau null bila tidak valid.
 */
export function clockLabel(value) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(value ?? "").trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return `${String(hours).padStart(2, "0")}.${String(minutes).padStart(2, "0")}`;
}

/**
 * "2026-12-04" -> { day: "4", month: "Des", weekday: "Jum", full: "Jum, 4 Des" }.
 */
export function dateLabel(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  const weekday = WEEKDAYS_SHORT[date.getUTCDay()];
  const monthName = MONTHS_SHORT[month - 1];
  return { day: String(day), month: monthName, weekday, full: `${weekday}, ${day} ${monthName}` };
}

export function categoryLabel(category) {
  return CATEGORY_LABELS[category] ?? "Pertandingan";
}

/**
 * Rentang MPR yang dicari host, mis. "MPR 1.200–1.900" (pemisah ribuan
 * id-ID, audit 2026-12 P1-8). Rentang kosong berarti semua level, dan hanya
 * satu batas berarti terbuka sebelah.
 */
export function ratingRangeLabel(minRating, maxRating) {
  const min = integer(minRating);
  const max = integer(maxRating);
  const minLabel = min !== null ? formatRatingValue(min) : null;
  const maxLabel = max !== null ? formatRatingValue(max) : null;
  // Rentang kosong = semua level. Batas 0/4999 dianggap "tidak dibatasi"
  // karena model daftar mengisi default 0 dan 4999 saat host tidak memilih
  // rentang (Phase 2 audit: MPR adalah rekomendasi, bukan gerbang).
  const hasMin = min !== null && min > 0;
  const hasMax = max !== null && max > 0 && max < 4999;
  if (!hasMin && !hasMax) return "Semua level";
  if (hasMin && hasMax) return `Disarankan MPR ${minLabel}–${maxLabel}`;
  if (hasMin) return `Disarankan MPR ≥ ${minLabel}`;
  return `Disarankan MPR ≤ ${maxLabel}`;
}

function isPrivateMatch(match) {
  return match?.is_private === true;
}

/**
 * Menyaring baris peserta yang benar-benar mengisi laga, lalu memisahkannya
 * menjadi peserta terkonfirmasi dan yang masih menunggu jawaban host.
 */
export function rosterOf(match) {
  const organizerId = text(match?.organizer_id);
  const rows = Array.isArray(match?.match_participants) ? match.match_participants : [];
  const active = rows.filter((row) => {
    const status = text(asObject(row?.metadata).status) ?? "confirmed";
    return ACTIVE_PARTICIPANT_STATUSES.has(status);
  });
  const confirmed = active.filter((row) => {
    const status = text(asObject(row?.metadata).status) ?? "confirmed";
    return status === "confirmed";
  });
  const organizer = active.find(
    (row) => row?.is_organizer === true || (organizerId && row?.user_id === organizerId)
  );
  return { active, confirmed, organizer };
}

/**
 * Ringkasan isi laga dalam bentuk paling ringkas agar muat di satu baris
 * kartu: berapa kursi terisi dari kapasitasnya, dan statusnya bila penuh.
 */
export function participantsSummary(match) {
  const { confirmed } = rosterOf(match);
  const maxPlayers = integer(match?.max_players);
  const filled = confirmed.length;
  if (maxPlayers !== null && maxPlayers > 0) {
    return filled >= maxPlayers ? `${filled}/${maxPlayers} · penuh` : `${filled}/${maxPlayers} terisi`;
  }
  return `${filled} pemain`;
}

/**
 * Satu baris kartu beranda. `tone` hanya memilih warna label; teks kartu
 * seluruhnya berasal dari data pertandingan.
 */
export function buildScheduleCard(match, href) {
  const meta = asObject(match?.metadata);
  const date = dateLabel(match?.match_date);
  const startTime = clockLabel(match?.start_time);
  const endTime = clockLabel(meta.end_time);
  const { active } = rosterOf(match);

  const courtName =
    text(asObject(asArrayFirst(match?.tennis_courts)).name) ??
    text(meta.court_name) ??
    text(meta.court_address) ??
    "Lapangan menyusul";

  const city = text(meta.court_city);

  const host = text(match?.organizer_name);

  const tag = text(match?.status) === "full" ? "Penuh" : "Slot Terbuka";

  return {
    id: String(match?.id ?? ""),
    href,
    tag,
    tone: tag === "Penuh" ? "closed" : "open",
    title: text(match?.title) ?? categoryLabel(meta.category),
    category: categoryLabel(meta.category),
    host,
    date: date?.full ?? "Tanggal menyusul",
    time:
      startTime && endTime
        ? `${startTime}–${endTime} WITA`
        : startTime
        ? `${startTime} WITA`
        : "Jam menyusul",
    court: city ? `${courtName} · ${city}` : courtName,
    ratingRange: ratingRangeLabel(meta.min_rating, meta.max_rating),
    players: participantsSummary(match),
    playerCount: active.length,
  };
}

function asArrayFirst(value) {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * Mengambil beberapa laga mendatang untuk kartu beranda.
 *
 * Aturan pemilihan:
 * - laga privat tidak pernah tampil di beranda publik;
 * - laga seed/uji (metadata.seed = "dummy") dibuang dari beranda;
 * - laga yang tanggal/jam mulainya sudah lewat dibuang;
 * - urut dari tanggal dan jam terdekat.
 */
export function selectScheduleCards(matches, { limit = 3, now = new Date() } = {}) {
  const list = Array.isArray(matches) ? matches : [];
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const max = integer(limit) ?? 3;

  return list
    .filter((match) => match && !isPrivateMatch(match))
    .filter((match) => !isSeedMatch(match))
    .filter((match) => {
      const date = dateLabel(match.match_date);
      const start = clockLabel(match.start_time);
      if (!date || !start) return true;
      const iso = `${match.match_date}T${String(match.start_time).slice(0, 5)}:00+08:00`;
      const at = Date.parse(iso);
      return Number.isNaN(at) ? true : at > nowMs;
    })
    .sort((a, b) => {
      const left = `${a.match_date ?? ""} ${a.start_time ?? ""}`;
      const right = `${b.match_date ?? ""} ${b.start_time ?? ""}`;
      return left.localeCompare(right);
    })
    .slice(0, max)
    .map((match) => buildScheduleCard(match, `/matches/${match.id}`));
}