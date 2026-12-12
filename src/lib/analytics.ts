// src/lib/analytics.ts
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";

/**
 * Analytics event produk (temuan audit Phase 1). Fire-and-forget: kegagalan
 * tracking tidak boleh merusak alur pengguna. Event disimpan di
 * `public.analytics_events` (service-role only, migrasi 00085).
 *
 * Event yang dilacak: `signup` (trigger DB), `host_created`, `match_created`,
 * `score_confirmed`. Untuk melihat aggregate:
 *   SELECT event, count(*) FROM public.analytics_events GROUP BY event;
 */

export const ANALYTICS_EVENTS = {
  SIGNUP: "signup",
  HOST_CREATED: "host_created",
  MATCH_CREATED: "match_created",
  SCORE_CONFIRMED: "score_confirmed",
} as const;

export async function trackEvent(
  event: string,
  options?: { userId?: string | null; properties?: Record<string, unknown> }
): Promise<void> {
  try {
    const admin = createAdminClient();
    if (!admin) return;
    const { error } = await admin.from("analytics_events").insert({
      event,
      user_id: options?.userId ?? null,
      properties: options?.properties ?? {},
    });
    if (error) logError("analytics.track", error, { event });
  } catch (err) {
    logError("analytics.track", err, { event });
  }
}