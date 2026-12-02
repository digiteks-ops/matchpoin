/**
 * Aturan tampil tombol "Add to Home Screen".
 *
 * Modul murni (tanpa React/DOM) supaya keputusan kapan tombol muncul bisa
 * diuji lewat `node --test`, sementara komponen hanya membaca hasilnya.
 *
 * Dua jalur pemasangan:
 *   1. Android/Chrome/Edge/Samsung: browser memicu `beforeinstallprompt`; event
 *      itu disimpan lalu `prompt()` dipanggil saat pengguna menekan tombol.
 *   2. iOS/iPadOS Safari: tidak ada API pemasangan. Tombol tetap ditampilkan
 *      dan membuka panduan "Bagikan -> Tambah ke Layar Utama".
 */

/** Kunci localStorage penanda tombol pernah ditutup pengguna. */
export const INSTALL_DISMISS_KEY = "matchpoin:install-prompt-dismissed";

/**
 * Nama properti `window` tempat event `beforeinstallprompt` dititipkan.
 *
 * Event ini bisa terpicu sebelum komponen tombol selesai dimuat (komponennya
 * dimuat malas setelah hidrasi), jadi skrip bootstrap di layout menangkapnya
 * lebih dulu dan menyimpannya di sini agar tidak hilang.
 */
export const INSTALL_EVENT_KEY = "__matchpoinInstallPrompt";

/** Tombol tidak ditawarkan lagi selama ini setelah ditutup. */
export const INSTALL_DISMISS_DAYS = 14;

/**
 * Skrip kecil yang ditanam di `<body>` layout sebelum komponen lain.
 *
 * `beforeinstallprompt` hanya dipicu sekali oleh browser, kadang sebelum
 * komponen tombol selesai diunduh. Skrip ini menahannya lebih dulu (wajib
 * `preventDefault`) dan menyimpannya di `window[INSTALL_EVENT_KEY]` supaya
 * tombol masih bisa memanggil `prompt()` nanti.
 *
 * Skrip ini juga mendaftarkan service worker yang dibutuhkan Chrome/Edge
 * Android untuk pemasangan. Pendaftaran dilewati di localhost/127.0.0.1 agar
 * cache offline tidak mengganggu `next dev`.
 */
export const INSTALL_BOOTSTRAP_SCRIPT = `(function(){try{window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.${INSTALL_EVENT_KEY}=e})}catch(e){}try{if("serviceWorker" in navigator&&location.hostname!=="localhost"&&location.hostname!=="127.0.0.1"){window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})})}}catch(e){}})();`;

/** Path service worker yang disyaratkan Chrome/Edge Android untuk pemasangan. */
export const SERVICE_WORKER_URL = "/sw.js";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Deteksi iOS/iPadOS. iPad terbaru melaporkan dirinya sebagai Macintosh (platform
 * "MacIntel") dengan layar sentuh, jadi kasus itu ikut dihitung sebagai iPad.
 */
export function isIosDevice(input) {
  const { userAgent = "", platform = "", maxTouchPoints = 0 } = input ?? {};
  if (/iPad|iPhone|iPod/i.test(userAgent)) return true;
  return /Macintosh|MacIntel/i.test(`${platform} ${userAgent}`) && Number(maxTouchPoints) > 1;
}

/**
 * Deteksi Android. Dipakai untuk menampilkan tombol panduan manual ketika
 * `beforeinstallprompt` belum/tidak tersedia (mis. service worker belum aktif,
 * browser tidak memicu event, atau situs dibuka lewat IP pengembangan).
 */
export function isAndroidDevice(input) {
  const { userAgent = "" } = input ?? {};
  return /Android/i.test(userAgent);
}

/**
 * Apakah panduan manual cocok ditampilkan?
 *
 * Ditampilkan di semua perangkat iOS/iPadOS yang belum terpasang, apa pun
 * browsernya: Safari, Chrome, Edge, dan Firefox di iOS sama-sama menyediakan
 * "Tambah ke Layar Utama" lewat menu Bagikan (tidak ada API pemasangan di iOS).
 */
export function shouldShowIosGuide(input) {
  const { userAgent = "", platform = "", maxTouchPoints = 0, standalone = false } = input ?? {};
  if (standalone) return false;
  if (isStandaloneDisplay(input)) return false;
  return isIosDevice({ userAgent, platform, maxTouchPoints });
}

/**
 * Aplikasi sudah berjalan sebagai aplikasi terpasang (bukan tab browser).
 * `display-mode: standalone` dipakai Chrome/Android; `navigator.standalone`
 * dipakai Safari iOS.
 */
export function isStandaloneDisplay(input) {
  const { displayMode, navigatorStandalone } = input ?? {};
  if (navigatorStandalone === true) return true;
  return String(displayMode ?? "").toLowerCase().includes("standalone");
}

/**
 * Keputusan akhir tombol untuk satu kunjungan.
 *
 * `hasPromptEvent` hanya benar bila browser sudah memicu
 * `beforeinstallprompt` (Android/Chrome). Di iOS nilainya selalu false dan
 * tombol tetap muncul sebagai panduan. Android tanpa event juga tetap
 * ditampilkan dengan panduan manual, supaya tombol tidak hilang saat service
 * worker belum aktif (mis. saat pengembangan lewat IP lokal).
 */
export function resolveInstallPromptState(input) {
  const {
    userAgent = "",
    platform = "",
    maxTouchPoints = 0,
    standalone = false,
    navigatorStandalone = false,
    displayMode = "",
    hasPromptEvent = false,
    dismissedAt = null,
    now = Date.now(),
  } = input ?? {};

  const base = { userAgent, platform, maxTouchPoints, standalone, navigatorStandalone, displayMode };

  if (isStandaloneDisplay(base)) {
    return { show: false, mode: "none", reason: "installed" };
  }
  if (isDismissed(dismissedAt, now)) {
    return { show: false, mode: "none", reason: "dismissed" };
  }
  if (hasPromptEvent) {
    return { show: true, mode: "android", reason: null };
  }
  if (shouldShowIosGuide(base)) {
    return { show: true, mode: "ios", reason: null };
  }
  // Android tetap mendapat tombol walau event belum tersedia; kliknya membuka
  // panduan manual (menu browser -> Pasang aplikasi / Tambah ke layar utama).
  if (isAndroidDevice(base)) {
    return { show: true, mode: "android", reason: null };
  }
  return { show: false, mode: "none", reason: "unsupported" };
}

/** Penanda tutup masih berlaku bila belum lewat `INSTALL_DISMISS_DAYS`. */
export function isDismissed(dismissedAt, now = Date.now()) {
  if (!dismissedAt) return false;
  const at = typeof dismissedAt === "number" ? dismissedAt : new Date(dismissedAt).getTime();
  if (!Number.isFinite(at) || at <= 0) return false;
  return now - at < INSTALL_DISMISS_DAYS * DAY_MS;
}

/** Format "2026-12-02T..." atau epoch ms menjadi angka aman untuk dibandingkan. */
export function parseDismissedAt(raw) {
  if (raw === null || raw === undefined || raw === "") return null;
  const value = Number(raw);
  if (Number.isFinite(value) && value > 0) return value;
  const parsed = new Date(String(raw)).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}