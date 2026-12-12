import type { StorageUsageLevel } from "./usage-types";

/** Default quota for the Supabase Free plan: 1 GiB of file storage. */
export const DEFAULT_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024;

export const STORAGE_WARNING_PERCENT = 80;
export const STORAGE_CRITICAL_PERCENT = 95;

export function computeStoragePercent(
  totalBytes: number,
  limitBytes: number
): number {
  if (
    !Number.isFinite(totalBytes) ||
    !Number.isFinite(limitBytes) ||
    limitBytes <= 0
  ) {
    return 0;
  }
  return Math.min(100, Math.max(0, (totalBytes / limitBytes) * 100));
}

export function storageUsageLevel(percent: number): StorageUsageLevel {
  if (percent >= STORAGE_CRITICAL_PERCENT) return "critical";
  if (percent >= STORAGE_WARNING_PERCENT) return "warning";
  return "ok";
}

/** Formats a byte count in Bahasa Indonesia, e.g. "1,2 GB". */
export function formatStorageBytes(bytes: number, locale = "id-ID"): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  let unitIndex = 0;

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  const formatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: unitIndex === 0 || value >= 10 ? 0 : 1,
  });

  return `${formatter.format(value)} ${units[unitIndex]}`;
}