// Helper URL foto profil, dipakai server dan klien. Modul ini harus bebas
// dari API Node.js maupun browser.

/**
 * Merapikan URL avatar sebelum dirender.
 *
 * `NEXT_PUBLIC_SUPABASE_URL` kadang tersimpan dengan garis miring di akhir
 * (`https://project.supabase.co/`), sehingga `getPublicUrl()` menghasilkan
 * `https://project.supabase.co//storage/...`. Optimizer Next.js menolak URL
 * dengan garis miring ganda (`INVALID_IMAGE_OPTIMIZE_REQUEST`) dan gambar
 * tampak rusak. Nilai selain URL http(s) (mis. storage key lama) dianggap
 * tidak bisa ditampilkan agar UI memakai inisial, bukan gambar rusak.
 */
export function normalizeAvatarUrl(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^(blob|data):/i.test(trimmed)) return trimmed;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    parsed.pathname = parsed.pathname.replace(/\/{2,}/g, "/");
    return parsed.toString();
  } catch {
    return null;
  }
}

/** Menyusun URL publik avatar dari base URL project dan storage key. */
export function avatarPublicUrl(baseUrl, key) {
  if (typeof baseUrl !== "string" || typeof key !== "string") return null;
  const base = baseUrl.trim().replace(/[\\/]+$/, "");
  if (!/^https?:\/\//i.test(base)) return null;
  if (key.includes("..")) return null;
  // Key bisa berbentuk `avatars/{userId}/...` (endpoint aset) atau
  // `{userId}/...` (unggahan langsung dari browser).
  const path = key.replace(/^avatars\//, "");
  if (!path) return null;
  return `${base}/storage/v1/object/public/avatars/${path}`;
}
