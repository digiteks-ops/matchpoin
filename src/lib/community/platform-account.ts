import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Akun resmi MATCHPOIN. Akun ini adalah host komunitas MatchPoin, tetapi tidak
 * boleh tampil sebagai anggota biasa pada daftar anggota maupun klasemen
 * komunitas.
 */
export const PLATFORM_ACCOUNT_EMAIL = "matchpoin.id@gmail.com";

let cachedPlatformAccountId: string | null | undefined;

/**
 * ID akun resmi MATCHPOIN, atau null bila service role tidak tersedia / akun
 * belum ada. Hasil yang ditemukan di-cache selama proses server hidup.
 */
export async function getPlatformAccountId(): Promise<string | null> {
  if (cachedPlatformAccountId !== undefined) return cachedPlatformAccountId;

  const admin = createAdminClient();
  if (!admin) return null;

  const { data, error } = await admin
    .from("users")
    .select("id")
    .eq("email", PLATFORM_ACCOUNT_EMAIL)
    .maybeSingle();

  if (error) return null;

  cachedPlatformAccountId = (data as { id: string } | null)?.id ?? null;
  return cachedPlatformAccountId;
}