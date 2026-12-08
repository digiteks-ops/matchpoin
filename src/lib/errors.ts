/**
 * Short, user-facing error messages.
 *
 * Rules:
 * - Never show raw database or stack-trace text to players.
 * - Keep one short sentence that names what failed and what to do.
 * - Technical detail goes to the developer log only (logError).
 */

import { isDbDetailMessage } from "./errors-core.mjs";

export const ERROR_LOAD = "Gagal memuat data. Coba lagi.";
export const ERROR_CREATE_MATCH = "Pertandingan gagal dibuat.";
export const ERROR_INVITE = "Undangan gagal dikirim.";
export const ERROR_NETWORK = "Koneksi bermasalah. Periksa internet Anda.";
export const ERROR_GENERIC = "Terjadi kesalahan. Coba lagi.";

type ErrorLike = {
  code?: string;
  message?: string;
  details?: string | null;
  hint?: string | null;
} | null;

export function logError(scope: string, error: unknown, context?: Record<string, unknown>) {
  if (process.env.NODE_ENV === "production") {
    console.error(`[${scope}]`, error);
  } else {
    console.error(`[${scope}]`, error, context ?? {});
  }
  // Error monitoring (audit Phase 1): simpan juga di `public.app_errors`
  // saat berjalan di server. Fire-and-forget, tidak pernah melempar.
  if (typeof window === "undefined") {
    void import("./error-reporting")
      .then((mod) => mod.reportError(scope, error, context))
      .catch(() => {});
  }
}

export function isOffline(): boolean {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

function isNetworkError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  const message = (error as ErrorLike)?.message?.toLowerCase() ?? "";
  return (
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("load failed") ||
    message.includes("econnrefused")
  );
}

/**
 * Maps an internal error to a short message safe to display.
 * `fallback` should describe the action the user was attempting.
 *
 * Audit 2026-12: pesan Error whose message carries a PostgREST/Postgres shape
 * (`Could not find ...`, `relation ... does not exist`, `violates row-level
 * security`, a `(... code: XXXXX)` / bare-CODE suffix, or a URL — the forms
 * `throw new Error(error.message)` sites produce after a failed query) is
 * treated as raw DB detail and collapsed to the fallback. Friendly messages
 * thrown by services and RPC `result.message` strings do not match, so they
 * still reach the user; the dev console keeps the full error via logError.
 */
export function toUserMessage(error: unknown, fallback: string = ERROR_GENERIC): string {
  if (isOffline()) return ERROR_NETWORK;
  if (isNetworkError(error)) return ERROR_NETWORK;

  // Raw DB message (PostgREST error passed through a service's Error): never
  // show its text, only the mapped fallback. Services that wrap a failed query
  // in a friendly Indonesian sentence keep the original `.code` on the Error
  // (rating-service, player-service), so they are excluded here.
  if (
    error instanceof Error &&
    !(error as { code?: string }).code &&
    isDbDetailMessage(error.message)
  ) {
    return fallback;
  }

  const code = (error as ErrorLike)?.code;
  switch (code) {
    case "42501":
      return fallback;
    case "23503":
      return "Data terkait tidak ditemukan.";
    case "23505":
      return "Data sudah ada.";
    case "23514":
      // CHECK constraint (mis. jumlah pemain atau durasi di luar batas kolom).
      return "Data tidak memenuhi aturan pertandingan. Periksa jumlah pemain dan jadwal.";
    case "PGRST116":
      return "Data tidak ditemukan.";
    default:
      break;
  }

  return fallback;
}

/**
 * Pesan yang aman untuk respons API: pakai `error.message` HANYA bila bukan
 * pesan DB mentah (lihat errors-core.mjs), selain itu pakai fallback.
 * Dipakai route handler pada blok catch; detail teknis tetap masuk log via
 * logError sebelum respons dikirim.
 */
export function safeApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && !isDbDetailMessage(error.message)) {
    return error.message;
  }
  return fallback;
}

/**
 * Reads the `message` from a failed fetch Response, falling back to a short text.
 */
export async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { message?: unknown };
    if (typeof json.message === "string" && json.message.trim()) return json.message;
  } catch {
    // ignore parse failures; fall through to the fallback
  }
  return fallback;
}