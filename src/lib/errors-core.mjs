/**
 * Pure helpers for user-facing error mapping (audit 2026-12).
 *
 * Kept import-free and side-effect-free so scripts/unit can test it without
 * the "server-only" guard or TypeScript compilation. src/lib/errors.ts is the
 * canonical consumer.
 */

/**
 * Pesan Error yang membawa bentuk pesan mentah PostgREST/Postgres tidak boleh
 * ditampilkan ke pemain. Pesan ini muncul dari `throw new Error(error.message)`
 * di service setelah kueri gagal, misalnya:
 *   - "Could not find the function public.join_match in the schema cache"
 *   - "relation \"public.matches\" does not exist"
 *   - "new row violates row-level security policy for table \"matches\""
 *   - "... matches.23505" / "... failed. PGRST202" (kode tempel di ujung)
 *   - URL storage/endpoint internal
 *
 * Pesan ramah yang dilempar service (mis. "Slot pertandingan sudah penuh.")
 * dan pesan hasil RPC tidak cocok dengan pola ini, sehingga tetap sampai ke
 * pengguna. Detail teknis tetap masuk log via logError.
 */
export const DB_DETAIL_PATTERNS = [
  /https?:\/\/\S+/i,
  /\((?:code:)?\s*[0-9A-Za-z]{3,10}\s*\)\s*$/i,
  // bare PostgREST/SQL code suffix at end of message (e.g. "... matches.23505"
  // or "... failed. PGRST202"); must be preceded by a separator so Indonesian
  // words like "terdahulu" are not mistaken for a code.
  /(?:\.|:\s+)[0-9A-Za-z]{3,10}\s*$/i,
  // PostgREST code token anywhere in the message, e.g. "failed. PGRST202".
  /\bPGRST[0-9]{3}\b/i,
  /\.(?:supabase\.co|com|net|io)\b/i,
  /could not find the (?:function|relation|table)\b/i,
  /relation\b.*\bdoes not exist/i,
  /violates row-level security/i,
  /violates foreign key/i,
  /violates check constraint/i,
  /duplicate key value/i,
  /permission denied/i,
  /schema cache/i,
  /no rows returned/i,
  /failed due to connection/i,
];

export function isDbDetailMessage(message) {
  if (!message || message.length < 10) return false;
  return DB_DETAIL_PATTERNS.some((pattern) => pattern.test(message));
}