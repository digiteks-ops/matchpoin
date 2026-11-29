import "server-only";
import { timingSafeEqual } from "node:crypto";

/**
 * Otorisasi endpoint cron (`/api/cron/*`).
 *
 * - `CRON_SECRET` wajib di produksi: bila kosong, permintaan ditolak supaya
 *   endpoint tidak bisa dipicu siapa pun.
 * - Di luar produksi secret opsional agar `npm run dev` dan uji manual mudah.
 * - Header yang diterima: `Authorization: Bearer <secret>` atau `x-cron-secret`.
 */
export function isCronRequestAuthorized(request: Request): boolean {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  if (!secret) return process.env.NODE_ENV !== "production";

  const header = request.headers.get("authorization") ?? "";
  const bearer = header.toLowerCase().startsWith("bearer ")
    ? header.slice(7).trim()
    : "";
  const provided = bearer || (request.headers.get("x-cron-secret") ?? "").trim();
  if (!provided) return false;

  const left = Buffer.from(provided, "utf8");
  const right = Buffer.from(secret, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}