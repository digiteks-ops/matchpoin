/** Penanda localStorage: tombol pernah ditutup pengguna. */
export const INSTALL_DISMISS_KEY: string;
/** Nama properti `window` tempat event `beforeinstallprompt` dititipkan. */
export const INSTALL_EVENT_KEY: string;
/** Skrip bootstrap: menahan `beforeinstallprompt` agar tidak hilang. */
export const INSTALL_BOOTSTRAP_SCRIPT: string;
/** Path service worker yang disyaratkan Chrome/Edge Android untuk pemasangan. */
export const SERVICE_WORKER_URL: string;
/** Lama (hari) tombol tidak ditawarkan setelah ditutup. */
export const INSTALL_DISMISS_DAYS: number;

/** Event `beforeinstallprompt` milik Chromium (bukan bagian dari lib.dom). */
export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface InstallPromptState {
  show: boolean;
  mode: "android" | "ios" | "none";
  reason: "installed" | "dismissed" | "unsupported" | null;
}

export interface DeviceInput {
  userAgent?: string | null;
  platform?: string | null;
  maxTouchPoints?: number | null;
}

export interface InstallPromptInput extends DeviceInput {
  /** Safari iOS lama: `navigator.standalone`. */
  standalone?: boolean;
  /** Safari iOS baru: `navigator.standalone`. */
  navigatorStandalone?: boolean;
  displayMode?: string | null;
  hasPromptEvent?: boolean;
  dismissedAt?: number | string | null;
  now?: number;
}

export function isIosDevice(input?: DeviceInput | null): boolean;
export function isAndroidDevice(input?: DeviceInput | null): boolean;
export function shouldShowIosGuide(input?: InstallPromptInput | null): boolean;
export function isStandaloneDisplay(input?: InstallPromptInput | null): boolean;
export function resolveInstallPromptState(
  input?: InstallPromptInput | null
): InstallPromptState;
export function isDismissed(dismissedAt?: number | string | null, now?: number): boolean;
export function parseDismissedAt(raw?: string | number | null): number | null;
