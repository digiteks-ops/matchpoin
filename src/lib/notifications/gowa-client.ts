import "server-only";
import { toWhatsappJid } from "./whatsapp-core.mjs";

/**
 * Satu-satunya berkas yang memanggil REST API GOWA
 * (go-whatsapp-web-multidevice). Kredensial dibaca dari environment dan
 * TIDAK PERNAH dikirim ke klien atau ditulis ke log.
 *
 * Endpoint mengikuti OpenAPI upstream:
 *   POST {base}/send/message   { phone: "<62...>@s.whatsapp.net", message }
 *   GET  {base}/app/status     results.is_connected / results.is_logged_in
 * Basic Auth dari GOWA_BASIC_AUTH ("user:password"); X-Device-Id opsional.
 */

export interface GowaConfig {
  baseUrl: string;
  basicAuth: string;
  deviceId?: string;
}

export interface GowaSendResult {
  sent: boolean;
  reason?: string;
  /** Kegagalan sementara (instance mati/timeout/5xx) — boleh dicoba lagi. */
  retryable?: boolean;
}

export interface GowaStatus {
  /** `GOWA_ENABLED=true` (walau kredensial belum lengkap). */
  enabled: boolean;
  /** Instance merespons /app/status. */
  reachable: boolean;
  connected: boolean;
  loggedIn: boolean;
  error?: string;
}

export function getGowaConfig(): GowaConfig | null {
  if ((process.env.GOWA_ENABLED ?? "").trim().toLowerCase() !== "true") return null;
  const baseUrl = (process.env.GOWA_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const basicAuth = (process.env.GOWA_BASIC_AUTH ?? "").trim();
  if (!baseUrl || !basicAuth) return null;
  return {
    baseUrl,
    basicAuth,
    deviceId: (process.env.GOWA_DEVICE_ID ?? "").trim() || undefined,
  };
}

export function isGowaEnabled(): boolean {
  return getGowaConfig() !== null;
}

function authHeaders(config: GowaConfig): Record<string, string> {
  return {
    Authorization: `Basic ${Buffer.from(config.basicAuth, "utf8").toString("base64")}`,
    ...(config.deviceId ? { "X-Device-Id": config.deviceId } : {}),
  };
}

/** Kirim satu pesan teks. Nomor dinormalkan lewat `toWhatsappJid`. */
export async function gowaSendMessage(
  phone: string | null | undefined,
  message: string
): Promise<GowaSendResult> {
  const config = getGowaConfig();
  if (!config) return { sent: false, reason: "gowa-nonaktif", retryable: true };

  const jid = toWhatsappJid(phone ?? "");
  if (!jid) return { sent: false, reason: "nomor-tidak-sah" };
  if (!message.trim()) return { sent: false, reason: "pesan-kosong" };

  try {
    const response = await fetch(`${config.baseUrl}/send/message`, {
      method: "POST",
      headers: {
        ...authHeaders(config),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ phone: jid, message }),
      signal: AbortSignal.timeout(10_000),
    });

    if (!response.ok) {
      // Status saja; body bisa memuat nomor tujuan sehingga tidak disimpan.
      const retryable = response.status >= 500 || response.status === 429;
      return { sent: false, reason: `http-${response.status}`, retryable };
    }

    const payload = (await response.json().catch(() => null)) as
      | { code?: string; message?: string }
      | null;
    if (payload?.code && payload.code.toUpperCase() !== "SUCCESS") {
      // Kode non-SUCCESS (mis. nomor tidak terdaftar) bukan gangguan gateway.
      return { sent: false, reason: `gowa-${payload.code.toLowerCase()}` };
    }
    return { sent: true };
  } catch {
    return { sent: false, reason: "gowa-tidak-terjangkau", retryable: true };
  }
}

/** Cek apakah instance hidup dan nomor WhatsApp sudah tertaut. */
export async function gowaStatus(): Promise<GowaStatus> {
  const config = getGowaConfig();
  if (!config) {
    const requested = (process.env.GOWA_ENABLED ?? "").trim().toLowerCase() === "true";
    // Bedakan "sengaja tidak dipakai" dari "diminta aktif tapi belum lengkap",
    // supaya halaman admin tidak menampilkan status yang menyesatkan.
    return requested
      ? {
          enabled: true,
          reachable: false,
          connected: false,
          loggedIn: false,
          error: "kredensial-belum-lengkap",
        }
      : { enabled: false, reachable: false, connected: false, loggedIn: false };
  }

  try {
    const response = await fetch(`${config.baseUrl}/app/status`, {
      headers: authHeaders(config),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      return {
        enabled: true,
        reachable: true,
        connected: false,
        loggedIn: false,
        error: `http-${response.status}`,
      };
    }
    const payload = (await response.json().catch(() => null)) as
      | { results?: { is_connected?: boolean; is_logged_in?: boolean } }
      | null;
    return {
      enabled: true,
      reachable: true,
      connected: Boolean(payload?.results?.is_connected),
      loggedIn: Boolean(payload?.results?.is_logged_in),
    };
  } catch {
    return {
      enabled: true,
      reachable: false,
      connected: false,
      loggedIn: false,
      error: "tidak-terjangkau",
    };
  }
}
