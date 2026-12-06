/**
 * Satu sumber kebenaran untuk domain publik dan tautan sosial MATCHPOIN.
 *
 * Jangan menulis domain atau handle di file lain: impor SITE_URL/absoluteUrl
 * dan SOCIALS dari sini agar perubahan domain cukup di satu tempat.
 */

const DEFAULT_SITE_URL = "https://matchpoin.web.id";

function normalizeSiteUrl(value: string | undefined): string {
  const trimmed = (value ?? "").trim().replace(/\/+$/, "");
  return trimmed || DEFAULT_SITE_URL;
}

/** Alamat publik aplikasi, tanpa trailing slash (mis. https://matchpoin.web.id). */
export const SITE_URL = normalizeSiteUrl(process.env.NEXT_PUBLIC_SITE_URL);

export const SITE_NAME = "MATCHPOIN";

export const SOCIALS = {
  instagram: "https://www.instagram.com/joinmatchpoin/",
  instagramHandle: "@joinmatchpoin",
  threads: "https://www.threads.com/@joinmatchpoin",
  threadsHandle: "@joinmatchpoin",
  tiktok: "https://www.tiktok.com/@joinmatchpoin",
  tiktokHandle: "@joinmatchpoin",
} as const;

/** Ubah path relatif menjadi URL absolut pada domain publik. */
export function absoluteUrl(path = ""): string {
  const suffix = path.trim();
  if (!suffix) return SITE_URL;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(suffix)) return suffix;
  return `${SITE_URL}${suffix.startsWith("/") ? "" : "/"}${suffix}`;
}