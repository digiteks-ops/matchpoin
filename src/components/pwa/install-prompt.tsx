"use client";

import { useCallback, useEffect, useState } from "react";
import { Download, Loader2, MoreVertical, Share, Smartphone, SquarePlus, X } from "lucide-react";
import {
  INSTALL_DISMISS_KEY,
  INSTALL_EVENT_KEY,
  parseDismissedAt,
  resolveInstallPromptState,
  type BeforeInstallPromptEvent,
  type InstallPromptState,
} from "@/lib/pwa/install-prompt-core.mjs";

const HIDDEN: InstallPromptState = { show: false, mode: "none", reason: null };

function readDismissedAt(): number | null {
  try {
    return parseDismissedAt(window.localStorage.getItem(INSTALL_DISMISS_KEY));
  } catch {
    // Mode privat / penyimpanan diblokir: anggap belum pernah ditutup.
    return null;
  }
}

function writeDismissedAt(value: number) {
  try {
    window.localStorage.setItem(INSTALL_DISMISS_KEY, String(value));
  } catch {
    // Mode privat / penyimpanan diblokir: tombol tetap bisa ditutup.
  }
}

/** Mode tampilan saat ini, untuk mendeteksi aplikasi yang sudah terpasang. */
function currentDisplayMode(): string {
  const modes = ["standalone", "fullscreen", "minimal-ui"] as const;
  return modes.find((mode) => window.matchMedia(`(display-mode: ${mode})`).matches) ?? "browser";
}

function detectState(hasPromptEvent: boolean): InstallPromptState {
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return resolveInstallPromptState({
    userAgent: nav.userAgent,
    platform: nav.platform,
    maxTouchPoints: nav.maxTouchPoints,
    navigatorStandalone: nav.standalone === true,
    displayMode: currentDisplayMode(),
    hasPromptEvent,
    dismissedAt: readDismissedAt(),
  });
}

/** Event yang ditangkap skrip bootstrap di `<body>` sebelum React hidup. */
function readEarlyPromptEvent(): BeforeInstallPromptEvent | null {
  const event = (window as unknown as Record<string, unknown>)[INSTALL_EVENT_KEY];
  return (event as BeforeInstallPromptEvent | undefined) ?? null;
}

/**
 * Tombol mengambang "Add to Home Screen" untuk Android dan iOS.
 *
 * - Android/Chrome/Edge/Samsung: memakai event `beforeinstallprompt`. Event
 *   ditahan lebih dulu oleh `INSTALL_BOOTSTRAP_SCRIPT` di layout, lalu
 *   `prompt()` dipanggil dari klik pengguna.
 * - iOS/iPadOS: tidak ada API pemasangan, jadi tombol membuka panduan singkat
 *   "Bagikan -> Tambah ke Layar Utama".
 * - Tidak tampil bila aplikasi sudah dibuka sebagai aplikasi terpasang, bila
 *   pengguna menutupnya (14 hari), atau di browser tanpa jalur pemasangan.
 */
export function InstallPrompt() {
  const [state, setState] = useState<InstallPromptState>(HIDDEN);
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [busy, setBusy] = useState(false);
  // Opened from the permanent "Pasang Aplikasi" entry on /profile, even after
  // the banner was dismissed for 14 days.
  const [forceShow, setForceShow] = useState(false);

  useEffect(() => {
    const sync = (event: BeforeInstallPromptEvent | null) => {
      setPromptEvent(event);
      setState(detectState(Boolean(event)));
    };

    // Event bisa sudah terpicu sebelum komponen ini selesai diunduh.
    sync(readEarlyPromptEvent());

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      sync(event as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setPromptEvent(null);
      setShowGuide(false);
      setState(HIDDEN);
      setForceShow(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onInstalled);

    // Sembunyikan tombol begitu aplikasi dibuka sebagai aplikasi terpasang.
    const standaloneQuery = window.matchMedia("(display-mode: standalone)");
    const onDisplayModeChange = () => {
      if (standaloneQuery.matches) setState(HIDDEN);
    };
    standaloneQuery.addEventListener("change", onDisplayModeChange);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      standaloneQuery.removeEventListener("change", onDisplayModeChange);
    };
  }, []);

  const dismiss = useCallback(() => {
    writeDismissedAt(Date.now());
    setShowGuide(false);
    setState(HIDDEN);
    setForceShow(false);
  }, []);

  const handleInstall = useCallback(async () => {
    if (!promptEvent) {
      // iOS / browser tanpa API pemasangan: tampilkan panduan manual.
      setShowGuide(true);
      return;
    }
    setBusy(true);
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      // Event hanya bisa dipakai sekali; kalau pengguna menolak, jangan
      // ditawarkan lagi sampai masa tenggang habis.
      setPromptEvent(null);
      if (choice?.outcome !== "accepted") writeDismissedAt(Date.now());
      setState(HIDDEN);
      setForceShow(false);
    } finally {
      setBusy(false);
    }
  }, [promptEvent]);

  // Permanent entry on /profile asks the prompt to open on demand.
  useEffect(() => {
    const openFromProfile = () => {
      setForceShow(true);
      if (promptEvent) {
        void handleInstall();
      } else {
        setShowGuide(true);
      }
    };
    window.addEventListener("matchpoin:install", openFromProfile);
    return () => window.removeEventListener("matchpoin:install", openFromProfile);
  }, [promptEvent, handleInstall]);

  // Compensate the FAB stack while the mobile install banner is visible.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("install-banner-open", state.show || forceShow);
    return () => root.classList.remove("install-banner-open");
  }, [state.show, forceShow]);

  if (!state.show && !forceShow) return null;

  const isIosGuide = state.mode === "ios";

  return (
    <>
      {/* Mobile: full-width banner pinned directly above the bottom tab bar. */}
      <div
        className="fixed inset-x-0 z-40 flex h-14 items-center gap-2.5 border-t border-line bg-paper px-4 shadow-[0_-8px_24px_rgba(11,31,68,0.08)] md:hidden"
        style={{ bottom: "calc(env(safe-area-inset-bottom) + 56px)" }}
      >
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ink text-ball">
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Smartphone className="h-4 w-4" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold leading-tight text-ink">Pasang MATCHPOIN</p>
          <p className="truncate text-[11px] leading-tight text-slate-500">
            Buka lebih cepat dari layar utama
          </p>
        </div>
        <button
          type="button"
          onClick={handleInstall}
          disabled={busy}
          className="h-9 shrink-0 rounded-lg bg-ball px-3.5 text-sm font-bold text-ink transition-colors hover:bg-matchpoin-tennis-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 disabled:opacity-70"
        >
          Pasang
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Tutup tawaran pasang aplikasi"
          className="flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-court hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ball"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Desktop: small bottom-left pill, at most once per session. */}
      <div className="fixed bottom-6 left-6 z-40 hidden items-center rounded-full bg-ball pr-1.5 shadow-lg shadow-ink/20 ring-1 ring-ink/10 md:flex">
        <button
          type="button"
          onClick={handleInstall}
          disabled={busy}
          title="Pasang aplikasi MATCHPOIN"
          className="group flex items-center gap-2.5 rounded-l-full py-2 pl-2 pr-2.5 text-left text-ink transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-ball disabled:opacity-70"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ink text-ball">
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Smartphone className="h-4 w-4" />
            )}
          </span>
          <span className="flex flex-col leading-tight">
            <span className="text-[9px] font-bold uppercase tracking-[0.12em] text-ink/60">
              Tambah ke Layar Utama
            </span>
            <span className="text-sm font-extrabold">Pasang Aplikasi</span>
          </span>
        </button>
        <span className="h-6 w-px shrink-0 bg-ink/15" aria-hidden="true" />
        <button
          type="button"
          onClick={dismiss}
          aria-label="Tutup tawaran pasang aplikasi"
          title="Tutup"
          className="ml-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink/60 transition-colors hover:bg-ink/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 p-4 backdrop-blur-sm sm:items-center">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="install-guide-title"
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-matchpoin-tennis text-matchpoin-navy">
                  <Smartphone className="h-5 w-5" />
                </span>
                <div>
                  <h2
                    id="install-guide-title"
                    className="font-heading text-base font-extrabold text-slate-900"
                  >
                    Tambah ke Layar Utama
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">
                    MATCHPOIN bisa dibuka seperti aplikasi biasa, tanpa lewat browser.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Tutup panduan"
                className="rounded-full p-1 text-slate-400 transition-colors hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <ol className="mt-4 space-y-3 text-xs text-slate-600">
              {isIosGuide ? (
                <>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <Share className="h-3.5 w-3.5 text-matchpoin-navy" />
                    </span>
                    <span>
                      Ketuk tombol <strong>Bagikan</strong> (ikon kotak dengan panah) di Safari.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <SquarePlus className="h-3.5 w-3.5 text-matchpoin-navy" />
                    </span>
                    <span>
                      Pilih <strong>Tambah ke Layar Utama</strong>, lalu ketuk{" "}
                      <strong>Tambah</strong>.
                    </span>
                  </li>
                </>
              ) : (
                <>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <MoreVertical className="h-3.5 w-3.5 text-matchpoin-navy" />
                    </span>
                    <span>
                      Buka menu browser (ikon <strong>tiga titik</strong>) di kanan atas.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <Download className="h-3.5 w-3.5 text-matchpoin-navy" />
                    </span>
                    <span>
                      Pilih <strong>Pasang aplikasi</strong> atau{" "}
                      <strong>Tambahkan ke layar utama</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100">
                      <SquarePlus className="h-3.5 w-3.5 text-matchpoin-navy" />
                    </span>
                    <span>
                      Ketuk <strong>Pasang</strong> / <strong>Tambah</strong> untuk menyelesaikan.
                    </span>
                  </li>
                </>
              )}
            </ol>

            <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
              {isIosGuide
                ? "Di iPhone/iPad, pemasangan hanya lewat menu Bagikan. Tombol ini akan hilang otomatis setelah aplikasi terpasang."
                : "Jika menu pemasangan belum muncul, buka MATCHPOIN di Chrome/Edge lalu coba lagi."}
            </p>

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="flex-1 rounded-lg bg-matchpoin-tennis px-3 py-2 text-xs font-bold text-matchpoin-navy transition-colors hover:bg-matchpoin-tennis-hover"
              >
                Mengerti
              </button>
              <button
                type="button"
                onClick={dismiss}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-500 transition-colors hover:border-slate-300 hover:text-slate-700"
              >
                Jangan tawarkan
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
