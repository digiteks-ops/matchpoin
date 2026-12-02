import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  INSTALL_BOOTSTRAP_SCRIPT,
  INSTALL_DISMISS_DAYS,
  INSTALL_DISMISS_KEY,
  INSTALL_EVENT_KEY,
  isAndroidDevice,
  isDismissed,
  isIosDevice,
  isStandaloneDisplay,
  parseDismissedAt,
  resolveInstallPromptState,
  shouldShowIosGuide,
} from "../../src/lib/pwa/install-prompt-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1";
const IPAD_MACINTEL =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36";
const WINDOWS_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-02T10:00:00Z").getTime();

test("deteksi iOS mencakup iPhone, iPad, dan iPad yang menyamar sebagai Mac", () => {
  assert.equal(isIosDevice({ userAgent: IPHONE_SAFARI }), true);
  assert.equal(isIosDevice({ userAgent: IPHONE_CHROME }), true);
  // iPadOS 13+ mengirim UA desktop; layar sentuh membedakannya dari Mac asli.
  assert.equal(isIosDevice({ userAgent: IPAD_MACINTEL, platform: "MacIntel", maxTouchPoints: 5 }), true);
  assert.equal(isIosDevice({ userAgent: IPAD_MACINTEL, platform: "MacIntel", maxTouchPoints: 0 }), false);
  assert.equal(isIosDevice({ userAgent: ANDROID_CHROME }), false);
  assert.equal(isIosDevice({}), false);
});

test("mode standalone dikenali dari matchMedia maupun navigator.standalone", () => {
  assert.equal(isStandaloneDisplay({ displayMode: "standalone" }), true);
  assert.equal(isStandaloneDisplay({ navigatorStandalone: true }), true);
  assert.equal(isStandaloneDisplay({ displayMode: "browser" }), false);
  assert.equal(isStandaloneDisplay({}), false);
});

test("tombol tampil di Android saat event pemasangan tersedia", () => {
  const state = resolveInstallPromptState({
    userAgent: ANDROID_CHROME,
    hasPromptEvent: true,
    now: NOW,
  });
  assert.deepEqual(state, { show: true, mode: "android", reason: null });
});

test("Android tanpa event tetap mendapat tombol panduan manual", () => {
  assert.equal(isAndroidDevice({ userAgent: ANDROID_CHROME }), true);
  assert.equal(isAndroidDevice({ userAgent: IPHONE_SAFARI }), false);
  const state = resolveInstallPromptState({ userAgent: ANDROID_CHROME, now: NOW });
  assert.deepEqual(state, { show: true, mode: "android", reason: null });
});

test("tombol tampil sebagai panduan di iOS meski tanpa event pemasangan", () => {
  const state = resolveInstallPromptState({ userAgent: IPHONE_SAFARI, now: NOW });
  assert.deepEqual(state, { show: true, mode: "ios", reason: null });
  assert.equal(shouldShowIosGuide({ userAgent: IPHONE_CHROME }), true);
});

test("tombol disembunyikan di desktop tanpa jalur pemasangan", () => {
  const state = resolveInstallPromptState({ userAgent: WINDOWS_CHROME, now: NOW });
  assert.deepEqual(state, { show: false, mode: "none", reason: "unsupported" });
});

test("aplikasi yang sudah terpasang tidak ditawari lagi", () => {
  assert.equal(
    resolveInstallPromptState({
      userAgent: ANDROID_CHROME,
      hasPromptEvent: true,
      displayMode: "standalone",
      now: NOW,
    }).reason,
    "installed"
  );
  assert.equal(
    resolveInstallPromptState({
      userAgent: IPHONE_SAFARI,
      navigatorStandalone: true,
      now: NOW,
    }).reason,
    "installed"
  );
  assert.equal(shouldShowIosGuide({ userAgent: IPHONE_SAFARI, navigatorStandalone: true }), false);
});

test("penutupan tombol berlaku 14 hari lalu ditawarkan kembali", () => {
  assert.equal(INSTALL_DISMISS_DAYS, 14);
  assert.equal(isDismissed(NOW, NOW), true);
  assert.equal(isDismissed(NOW - 13 * DAY_MS, NOW), true);
  assert.equal(isDismissed(NOW - 15 * DAY_MS, NOW), false);
  assert.equal(isDismissed(null, NOW), false);
  assert.equal(isDismissed("bukan tanggal", NOW), false);

  // Ditolak 3 hari lalu: masih dalam masa tenggang.
  const recent = resolveInstallPromptState({
    userAgent: ANDROID_CHROME,
    hasPromptEvent: true,
    dismissedAt: NOW - 3 * DAY_MS,
    now: NOW,
  });
  assert.deepEqual(recent, { show: false, mode: "none", reason: "dismissed" });

  // Ditolak 20 hari lalu: tombol muncul lagi.
  const expired = resolveInstallPromptState({
    userAgent: ANDROID_CHROME,
    hasPromptEvent: true,
    dismissedAt: NOW - 20 * DAY_MS,
    now: NOW,
  });
  assert.deepEqual(expired, { show: true, mode: "android", reason: null });
});

test("penanda tutup dibaca dari angka maupun string ISO", () => {
  assert.equal(parseDismissedAt(""), null);
  assert.equal(parseDismissedAt(null), null);
  assert.equal(parseDismissedAt(undefined), null);
  assert.equal(parseDismissedAt("n/a"), null);
  assert.equal(parseDismissedAt(String(NOW)), NOW);
  assert.equal(parseDismissedAt(NOW), NOW);
  assert.equal(parseDismissedAt("2026-12-02T10:00:00.000Z"), NOW);
  // Nilai tersimpan dinormalisasi ke angka oleh `isDismissed`.
  assert.equal(isDismissed(parseDismissedAt("2026-12-01T10:00:00.000Z"), NOW), true);
});

test("manifest memberi nama, ikon 192/512, dan maskable untuk Android", async () => {
  const manifest = JSON.parse(await read("public/manifest.webmanifest"));

  assert.equal(manifest.short_name, "MATCHPOIN");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#0B1F44");
  assert.equal(manifest.background_color, "#0B1F44");
  assert.equal(manifest.lang, "id");

  const sizes = manifest.icons.map((icon) => `${icon.sizes}:${icon.purpose}`);
  assert.ok(sizes.includes("192x192:any"));
  assert.ok(sizes.includes("512x512:any"));
  // Android memotong ikon sesuai bentuk peluncur, jadi butuh versi maskable.
  assert.ok(sizes.includes("512x512:maskable"));
  for (const icon of manifest.icons) {
    assert.match(icon.src, /^\/icons\/[a-z0-9-]+\.png$/);
    assert.equal(icon.type, "image/png");
  }
});

test("layout mendeklarasikan manifest, ikon Apple, dan tema PWA", async () => {
  const layout = await read("src/app/layout.tsx");

  assert.match(layout, /manifest: "\/manifest\.webmanifest"/);
  assert.match(layout, /appleWebApp: \{/);
  assert.match(layout, /apple: \[\{ url: "\/icons\/apple-touch-icon\.png", sizes: "180x180"/);
  assert.match(layout, /viewportFit: "cover"/);
  assert.match(layout, /themeColor: "#0B1F44"/);
  assert.match(layout, /<InstallPromptLoader \/>/);
  assert.match(layout, /import \{ INSTALL_BOOTSTRAP_SCRIPT \}/);
  assert.match(layout, /dangerouslySetInnerHTML=\{\{ __html: INSTALL_BOOTSTRAP_SCRIPT \}\}/);
});

test("skrip bootstrap menahan beforeinstallprompt dan mendaftarkan service worker", async () => {
  assert.match(INSTALL_BOOTSTRAP_SCRIPT, /beforeinstallprompt/);
  assert.match(INSTALL_BOOTSTRAP_SCRIPT, /e\.preventDefault\(\)/);
  assert.ok(INSTALL_BOOTSTRAP_SCRIPT.includes(INSTALL_EVENT_KEY));
  assert.match(INSTALL_BOOTSTRAP_SCRIPT, /serviceWorker\.register\("\/sw\.js"/);
  // Cegah cache offline mengganggu next dev di localhost.
  assert.match(INSTALL_BOOTSTRAP_SCRIPT, /localhost/);
  assert.match(INSTALL_BOOTSTRAP_SCRIPT, /127\.0\.0\.1/);
});

test("service worker punya handler fetch dan hanya fallback untuk navigasi", async () => {
  const sw = await read("public/sw.js");

  assert.match(sw, /addEventListener\("install"/);
  assert.match(sw, /addEventListener\("activate"/);
  assert.match(sw, /addEventListener\("fetch"/);
  assert.match(sw, /request\.mode !== "navigate"/);
  // Data pertandingan/rating harus selalu segar, bukan dari cache.
  assert.match(sw, /request\.method !== "GET"/);
  assert.match(sw, /OFFLINE_URL = "\/offline\.html"/);
  assert.match(sw, /caches\.delete/);
});

test("komponen tombol memakai prompt(), panduan iOS, dan masa tenggang tutup", async () => {
  const component = await read("src/components/pwa/install-prompt.tsx");

  assert.match(component, /await promptEvent\.prompt\(\)/);
  assert.match(component, /promptEvent\.userChoice/);
  assert.match(component, /addEventListener\("appinstalled"/);
  assert.match(component, /\(display-mode: standalone\)/);
  assert.match(component, /document\.createElement|localStorage/);
  assert.match(component, /Pasang Aplikasi/);
  assert.match(component, /Tambah ke Layar Utama/);
  assert.match(component, /aria-label="Tutup tawaran pasang aplikasi"/);

  // Penulisan localStorage selalu dibungkus try/catch (mode privat bisa melempar).
  assert.match(component, /function writeDismissedAt[\s\S]{0,200}catch/);

  const loader = await read("src/components/pwa/install-prompt-loader.tsx");
  assert.match(loader, /dynamic\(/);
  assert.match(loader, /ssr: false/);
});
