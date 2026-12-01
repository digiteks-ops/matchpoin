import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const read = (relative) => readFile(new URL(relative, root), "utf8");

async function sourceFiles() {
  const entries = await readdir(new URL("src", root), { recursive: true });
  return entries
    .filter((entry) => /\.(ts|tsx|mjs)$/.test(entry))
    .map((entry) => entry.replace(/\\/g, "/"));
}

const siteConfig = await read("src/lib/site-config.ts");
const layout = await read("src/app/layout.tsx");
const sitemap = await read("src/app/sitemap.ts");
const robots = await read("src/app/robots.ts");
const referralCard = await read("src/components/community/referral-link-card.tsx");
const footer = await read("src/components/layout/footer.tsx");
const home = await read("src/app/page.tsx");
const socialLinks = await read("src/components/layout/social-links.tsx");
const packageJson = JSON.parse(await read("package.json"));
const envExample = await read(".env.example");

test("konfigurasi situs menjadi satu sumber domain dan tautan sosial", () => {
  assert.match(siteConfig, /NEXT_PUBLIC_SITE_URL/);
  assert.match(siteConfig, /"https:\/\/matchpoin\.web\.id"/);
  assert.match(siteConfig, /instagram:\s*"https:\/\/www\.instagram\.com\/joinmatchpoin\/"/);
  assert.match(siteConfig, /threads:\s*"https:\/\/www\.threads\.com\/@joinmatchpoin"/);
  assert.match(siteConfig, /export function absoluteUrl\(/);
});

test("tidak ada domain produksi atau APP_URL lama yang ditulis di src", async () => {
  const files = await sourceFiles();
  const offenders = [];
  for (const file of files) {
    const source = await readFile(new URL(`src/${file}`, root), "utf8");
    if (/vercel\.app/i.test(source)) offenders.push(`${file}: vercel.app`);
    if (/matchpoin\.web\.id/i.test(source) && file !== "lib/site-config.ts") {
      offenders.push(`${file}: matchpoin.web.id`);
    }
    if (/NEXT_PUBLIC_APP_URL/.test(source)) offenders.push(`${file}: NEXT_PUBLIC_APP_URL`);
    if (/www\.instagram\.com|threads\.com\/@joinmatchpoin/i.test(source) && file !== "lib/site-config.ts") {
      offenders.push(`${file}: handle sosial hardcoded`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("metadata, sitemap, dan robots memakai SITE_URL", () => {
  assert.match(layout, /metadataBase: new URL\(SITE_URL\)/);
  assert.match(layout, /openGraph: \{/);
  // Canonical global di root layout membuat semua halaman menunjuk ke beranda,
  // jadi canonical hanya boleh ada di halaman beranda.
  assert.doesNotMatch(layout, /alternates:/);
  assert.match(home, /alternates: \{ canonical: "\/" \}/);
  assert.match(sitemap, /import \{ absoluteUrl \} from "@\/lib\/site-config"/);
  assert.match(sitemap, /"\/communities"/);
  assert.match(robots, /import \{ SITE_URL \} from "@\/lib\/site-config"/);
  assert.match(robots, /sitemap: `\$\{SITE_URL\}\/sitemap\.xml`/);
});

test("kartu referral membuat QR dari tautan yang sama dan bisa diunduh", () => {
  assert.ok(packageJson.dependencies.qrcode, "paket qrcode terpasang");
  assert.match(referralCard, /import \{ SITE_URL \} from "@\/lib\/site-config"/);
  assert.match(referralCard, /QRCode\.toDataURL\(fullUrl/);
  assert.match(referralCard, /width: 1024/);
  assert.match(referralCard, /margin: 4/);
  assert.match(referralCard, /matchpoin-referral-\$\{/);
  assert.match(referralCard, /download = filename/);
  // Tautan yang disalin memakai `fullUrl` yang sama dengan isi QR.
  assert.match(referralCard, /navigator\.clipboard\.writeText\(fullUrl\)/);
});

test("tautan sosial tampil di footer dan beranda dengan target aman", () => {
  assert.match(socialLinks, /SOCIALS\.instagram/);
  assert.match(socialLinks, /SOCIALS\.threads/);
  assert.match(socialLinks, /target="_blank"/);
  assert.match(socialLinks, /rel="noopener noreferrer"/);
  assert.match(socialLinks, /aria-label="Instagram Matchpoin"/);
  assert.match(socialLinks, /aria-label="Threads Matchpoin"/);
  assert.match(socialLinks, /min-h-\[44px\]/);
  assert.match(footer, /<SocialLinks variant="dark" \/>/);
  assert.match(home, /<SocialLinks variant="light" \/>/);
  assert.match(home, /Ikuti kami/);
});

test("env example mendokumentasikan NEXT_PUBLIC_SITE_URL", () => {
  assert.match(envExample, /NEXT_PUBLIC_SITE_URL=https:\/\/matchpoin\.web\.id/);
});