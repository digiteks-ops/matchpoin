// src/lib/error-reporting.ts
//
// Tidak mengimpor createAdminClient secara statis: file ini ikut ter-bundle
// oleh client component src/app/chat/page.tsx lewat `@/lib/errors`, sehingga
// import statis ke modul service-role (yang kini ber-guard "server-only")
// menggagalkan build. Supabase admin client dimuat dinamis hanya saat
// reportError berjalan di server.
type AdminClient = {
  from: (table: string) => {
    insert: (row: Record<string, unknown>) => Promise<{ error: { message?: string } | null }>;
  };
};

/**
 * Persistensi error sisi server (temuan audit Phase 1 — error monitoring).
 * Dipanggil oleh `logError()` hanya di server; tidak pernah melempar error:
 * monitoring tidak boleh menutupi error aslinya. Baris tersimpan di
 * `public.app_errors` (service-role only, RLS aktif tanpa policy, 00085).
 *
 * Untuk meninjau: SELECT scope, message, code, created_at
 * FROM public.app_errors ORDER BY created_at DESC LIMIT 50;
 */

let persistWarned = false;

export async function reportError(
  scope: string,
  error: unknown,
  context?: Record<string, unknown>
): Promise<void> {
  if (typeof window !== "undefined") return;
  try {
    const { createAdminClient } = await import("@/lib/supabase/admin");
    const admin = createAdminClient() as unknown as AdminClient | null;
    if (!admin) return;

    const err = error as { message?: string; code?: string } | undefined;
    const message =
      (typeof err?.message === "string" && err.message) ||
      (typeof error === "string" && error) ||
      "Unknown error";

    let safeContext: unknown = null;
    if (context && typeof context === "object") {
      try {
        safeContext = JSON.parse(JSON.stringify(context));
      } catch {
        safeContext = null;
      }
    }

    const { error: insertError } = await admin.from("app_errors").insert({
      scope: scope.slice(0, 120),
      message: message.slice(0, 500),
      code: typeof err?.code === "string" ? err.code.slice(0, 40) : null,
      context: safeContext,
    });
    if (insertError && !persistWarned) {
      persistWarned = true;
      console.error("[app_errors] persist gagal:", insertError.message);
    }
  } catch {
    // never throw from error reporting
  }
}