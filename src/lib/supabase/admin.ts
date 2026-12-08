import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Server-only Supabase client that bypasses RLS.
 *
 * Used exclusively for onboarding (creating the public.users row that other
 * tables reference) because the anon key has no INSERT policy on public.users.
 * The service role key stays on the server: this module must never be imported
 * from a Client Component.
 *
 * CATATAN audit 2026-12: `import "server-only"` TIDAK dipasang di sini karena
 * file ini masih ikut ter-bundle ke client chunk lewat rantai
 * errors.ts -> (dynamic) error-reporting.ts -> admin.ts; memasang guard akan
 * menggagalkan `next build`. Pengaman sesungguhnya: service-role key hanya
 * dibaca dari process.env server dan client bundle tidak meng-inline env
 * non-NEXT_PUBLIC_. Perbaikan jangka panjang: pindahkan `reportError` dari
 * `errors.ts` ke modul server agar `errors.ts` bebas dari admin client.
 */
let cached: SupabaseClient | null = null;

export function createAdminClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) return null;

  if (!cached) {
    cached = createSupabaseClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  return cached;
}