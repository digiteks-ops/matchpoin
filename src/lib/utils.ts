import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Zona waktu platform: WITA (Waktu Indonesia Tengah) / GMT+8.
 * Satu sumber kebenaran untuk semua tampilan dan perhitungan jam.
 * WIB (Asia/Jakarta, GMT+7) TIDAK dipakai di aplikasi ini.
 */
export const PLATFORM_TIME_ZONE = "Asia/Makassar";
/** Offset ISO untuk WITA/GMT+8, dipakai saat menggabungkan tanggal + jam lokal. */
export const PLATFORM_UTC_OFFSET = "+08:00";
/** Label singkat zona waktu platform untuk UI. */
export const PLATFORM_TIME_ZONE_LABEL = "WITA";

/**
 * Today's calendar date (YYYY-MM-DD) in the platform timezone (Asia/Makassar).
 * Server and client agree because the timezone is explicit.
 */
export function todayInPlatformTimeZone(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PLATFORM_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

/**
 * Builds a timezone-aware ISO string from a date and a time value.
 * Returns null when the input cannot be parsed.
 */
export function toPlatformIsoString(date: string, time: string): string | null {
  const normalized = time.length === 5 ? `${time}:00` : time;
  const parsed = new Date(`${date}T${normalized}${PLATFORM_UTC_OFFSET}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * Parses an HH:mm or HH:mm:ss time value into minutes since midnight.
 * Returns null when the value is not a valid time.
 */
export function timeToMinutes(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(time.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return hours * 60 + minutes;
}

/**
 * Adds minutes to an HH:mm or HH:mm:ss value and returns it as HH:mm.
 * Returns an empty string for invalid input.
 */
export function addMinutesToTime(time: string, minutes: number): string {
  const total = timeToMinutes(time);
  if (total === null || !Number.isFinite(minutes)) return "";
  const end = (total + minutes + 24 * 60) % (24 * 60);
  const hours = Math.floor(end / 60);
  const mins = end % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

/**
 * Format currency in Indonesian Rupiah (IDR)
 */
export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

const TIME_ONLY_PATTERN = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Normalize a value into a valid Date.
 * Time-only strings (e.g. "18:00" or "18:00:00") are anchored to a fixed date
 * so Intl formatting never receives an invalid Date.
 */
function toValidDate(value: string | Date): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  const timeOnly = TIME_ONLY_PATTERN.exec(value.trim());
  const normalized = timeOnly
    ? `1970-01-01T${timeOnly[1].padStart(2, "0")}:${timeOnly[2]}:${timeOnly[3] ?? "00"}+08:00`
    : value;

  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Format date in Indonesian locale (Makassar timezone friendly)
 */
export function formatIndonesianDate(
  date: string | Date,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = toValidDate(date);
  if (!d) return "-";

  // Intl forbids mixing dateStyle with component options such as weekday/day/month.
  const hasComponents = Boolean(
    options &&
      (options.weekday !== undefined ||
        options.year !== undefined ||
        options.month !== undefined ||
        options.day !== undefined ||
        options.era !== undefined)
  );

  const resolved: Intl.DateTimeFormatOptions = hasComponents
    ? { timeZone: PLATFORM_TIME_ZONE, ...options }
    : { timeZone: PLATFORM_TIME_ZONE, dateStyle: "medium", ...options };

  return new Intl.DateTimeFormat("id-ID", resolved).format(d);
}

/**
 * Format 24-hour time in Indonesian locale
 */
export function formatIndonesianTime(
  date: string | Date,
  options?: Intl.DateTimeFormatOptions
): string {
  const d = toValidDate(date);
  if (!d) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: PLATFORM_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    ...options,
  }).format(d);
}
