import "server-only";
import { normalizeWhatsappNumber } from "./whatsapp-core.mjs";
import { gowaSendMessage, isGowaEnabled } from "./gowa-client";

/**
 * Satu antarmuka pengiriman WhatsApp dengan dua penyedia:
 *   - gowa   : GOWA REST API (satu klik, dipakai outbox)
 *   - legacy : gateway Fonnte/Wablas-compatible lama (WHATSAPP_API_*)
 *   - wame   : tidak ada gateway aktif; UI memakai tautan wa.me manual
 *
 * TODO: tambahkan penyedia WhatsApp Business API di sini bila dibutuhkan;
 * pemanggil hanya bergantung pada `sendWhatsappViaProvider`.
 */

export type WhatsappProviderKind = "gowa" | "legacy" | "wame";

export interface SendWhatsappResult {
  sent: boolean;
  /** Alasan saat `sent` false — untuk log internal, bukan teks pengguna. */
  reason?: string;
  /**
   * True bila kegagalan bersifat sementara (gateway mati, timeout, HTTP 5xx/429).
   * Baris outbox tetap `queued` dan tidak dihitung sebagai kegagalan nomor.
   */
  retryable?: boolean;
}

function hasLegacyConfig(): boolean {
  return Boolean(
    process.env.WHATSAPP_API_URL?.trim() && process.env.WHATSAPP_API_TOKEN?.trim()
  );
}

export function getWhatsappProviderKind(): WhatsappProviderKind {
  if (isGowaEnabled()) return "gowa";
  if (hasLegacyConfig()) return "legacy";
  return "wame";
}

export function isGatewayActive(): boolean {
  return getWhatsappProviderKind() !== "wame";
}

async function sendViaLegacy(to: string, message: string): Promise<SendWhatsappResult> {
  const url = process.env.WHATSAPP_API_URL!.trim();
  const token = process.env.WHATSAPP_API_TOKEN!.trim();
  const style = (process.env.WHATSAPP_API_STYLE ?? "form").trim().toLowerCase();

  try {
    const init: RequestInit =
      style === "json"
        ? {
            method: "POST",
            headers: {
              Authorization: token,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ phone: to, message }),
          }
        : (() => {
            const body = new FormData();
            body.append("target", to);
            body.append("message", message);
            return {
              method: "POST" as const,
              headers: { Authorization: token },
              body,
            };
          })();

    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(8_000) });
    if (!response.ok) {
      const retryable = response.status >= 500 || response.status === 429;
      return { sent: false, reason: `http-${response.status}`, retryable };
    }
    return { sent: true };
  } catch (error) {
    return {
      sent: false,
      reason: error instanceof Error ? error.message : "gagal-kirim",
      retryable: true,
    };
  }
}

/** Kirim satu pesan lewat penyedia aktif. */
export async function sendWhatsappViaProvider(
  target: string | null | undefined,
  message: string
): Promise<SendWhatsappResult> {
  const to = normalizeWhatsappNumber(target ?? "");
  if (!to) return { sent: false, reason: "nomor-tidak-sah" };
  if (!message.trim()) return { sent: false, reason: "pesan-kosong" };

  const provider = getWhatsappProviderKind();
  if (provider === "gowa") return gowaSendMessage(to, message);
  if (provider === "legacy") return sendViaLegacy(to, message);
  // Tanpa gateway: bukan salah nomor, jadi boleh dicoba lagi nanti.
  return { sent: false, reason: "gateway-belum-dikonfigurasi", retryable: true };
}
