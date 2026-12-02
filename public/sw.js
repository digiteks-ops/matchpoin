/**
 * Service worker minimal untuk MATCHPOIN.
 *
 * Tujuannya hanya memenuhi syarat "installable" (Chrome/Edge Android butuh
 * service worker dengan handler `fetch`) dan menyediakan fallback offline
 * sederhana. Tidak ada cache API/supabase: data pertandingan dan rating harus
 * selalu segar, jadi permintaan non-navigasi dibiarkan lewat apa adanya.
 */

// Naikkan versi ini bila daftar aset di bawah berubah.
const CACHE_NAME = "matchpoin-shell-v1";
const OFFLINE_URL = "/offline.html";
const PRECACHE_URLS = [OFFLINE_URL, "/icons/icon-192.png", "/icons/icon-512.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  // Hanya navigasi halaman yang punya fallback offline. Aset statis, API, dan
  // permintaan Supabase tetap memakai jaringan langsung.
  if (request.mode !== "navigate") return;

  event.respondWith(
    fetch(request).catch(async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(OFFLINE_URL);
      return cached ?? Response.error();
    })
  );
});

// Halaman yang terbuka bisa meminta service worker baru langsung aktif setelah
// pengguna menerima pembaruan.
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});