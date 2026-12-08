// src/lib/rate-limit.ts
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";

/**
 * Rate limiting ringan berbasis Supabase (tanpa infrastruktur tambahan).
 *
 * Counter disimpan di `public.rate_limits` dan di-upsert secara atomik oleh
 * RPC `check_rate_limit` (fixed window per key, migrasi 00085). Sengaja
 * fail-open: bila limiter sendiri bermasalah, permintaan tetap dilayani —
 * limiter rusak tidak boleh mematikan aplikasi. Proteksi edge yang lebih kuat
 * (Vercel WAF / Upstash) bisa ditambahkan nanti (audit P2-3).
 *
 * Pemakaian di route handler:
 *   const limited = await enforceRateLimit(`join:${user.id}`, 10, 600);
 *   if (limited) return limited;
 */

export type RateLimitResult =
  | { ok: true }
  | { ok: false; retryAfterSec: number };

export async function checkRateLimit(
  key: string,
  limit: number,
  windowSec: number
): Promise<RateLimitResult> {
  try {
    const admin = createAdminClient();
    if (!admin) return { ok: true };

    const { data, error } = await admin.rpc("check_rate_limit", {
      p_key: key,
      p_limit: limit,
      p_window_sec: windowSec,
    });
    if (error) {
      logError("rate_limit.check", error, { key });
      return { ok: true };
    }
    if (data === true) return { ok: true };
    return { ok: false, retryAfterSec: windowSec };
  } catch (err) {
    logError("rate_limit.check", err, { key });
    return { ok: true };
  }
}

export function rateLimitedResponse(retryAfterSec: number): NextResponse {
  return NextResponse.json(
    {
      success: false,
      message: "Terlalu banyak permintaan. Coba lagi beberapa saat.",
    },
    { status: 429, headers: { "Retry-After": String(Math.max(1, retryAfterSec)) } }
  );
}

/** Mengembalikan respons 429 bila lewat batas, selain itu `null` (boleh lanjut). */
export async function enforceRateLimit(
  key: string,
  limit: number,
  windowSec: number
): Promise<NextResponse | null> {
  const result = await checkRateLimit(key, limit, windowSec);
  return result.ok ? null : rateLimitedResponse(result.retryAfterSec);
}