import "server-only";
import { logError } from "@/lib/errors";
import { SITE_URL } from "@/lib/site-config";
import {
  buildCommunityJoinDecisionMessage,
  buildCommunityJoinRequestMessage,
  buildResultSubmittedWhatsappMessage,
  normalizeWhatsappNumber,
} from "./whatsapp-core.mjs";
import {
  getWhatsappProviderKind,
  isGatewayActive,
  sendWhatsappViaProvider,
  type SendWhatsappResult,
} from "./whatsapp-sender";
import { enqueueWhatsappMessage, getWhatsappRecipient } from "./whatsapp-outbox";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Pengiriman WhatsApp lewat penyedia aktif (GOWA atau gateway lama).
 *
 * Notifikasi otomatis TIDAK dikirim langsung dari request pengguna: pesan masuk
 * ke `whatsapp_outbox` lalu diproses bertahap (jeda 3–8 detik) oleh UI atau
 * cron. Dengan begitu:
 *   - GOWA_ENABLED=false tetap aman (tidak ada pengiriman, UI memakai wa.me),
 *   - batas 30/pembuat/hari dan 60/jam global dihormati,
 *   - penerima dengan wa_opt_out tidak pernah dikirimi.
 *
 * Kegagalan WhatsApp tidak pernah menggagalkan aksi utama.
 */

export type { SendWhatsappResult };

export function isWhatsappConfigured(): boolean {
  return isGatewayActive();
}

export function getWhatsappProvider(): "gowa" | "legacy" | "wame" {
  return getWhatsappProviderKind();
}

/** Kirim satu pesan langsung (dipakai tombol "Kirim pesan tes" admin). */
export async function sendWhatsappMessage(
  target: string | null | undefined,
  message: string
): Promise<SendWhatsappResult> {
  const to = normalizeWhatsappNumber(target ?? "");
  if (!to) return { sent: false, reason: "nomor-tidak-sah" };
  if (!message.trim()) return { sent: false, reason: "pesan-kosong" };
  return sendWhatsappViaProvider(to, message);
}

/**
 * Nomor WhatsApp seorang pemain dari `public.users.phone` (untuk tautan
 * kontak manual seperti "Chat Host"). Pengiriman otomatis tetap menghormati
 * opt-out di `whatsapp-outbox`.
 */
export async function getPlayerWhatsappNumber(userId: string): Promise<string | null> {
  if (!userId) return null;
  const recipient = await getWhatsappRecipient(userId);
  return recipient.phone;
}

async function enqueueForUser(input: {
  userId: string;
  type: string;
  body: string;
  createdBy?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
}): Promise<void> {
  const result = await enqueueWhatsappMessage(input);
  if (!result.queued) {
    // Gateway nonaktif bukan kesalahan: UI memakai tautan wa.me manual.
    if (result.reason === "gateway-nonaktif") return;
    // Alasan tidak berisi nomor atau rahasia; aman untuk log.
    logError("whatsapp.outbox.skipped", new Error(result.reason ?? "tidak-diantre"), {
      userId: input.userId,
      type: input.type,
    });
  }
}

/**
 * Beri tahu lawan lewat WhatsApp bahwa seorang host menantang.
 * Masuk antrean; pertandingan tetap dibuat meski gateway mati.
 */
export async function notifyChallengeViaWhatsapp(input: {
  inviteeId: string;
  message: string;
  inviterId?: string | null;
  matchId?: string | null;
}): Promise<void> {
  try {
    await enqueueForUser({
      userId: input.inviteeId,
      type: "challenge",
      body: input.message,
      createdBy: input.inviterId ?? null,
      relatedType: "match",
      relatedId: input.matchId ?? null,
    });
  } catch (error) {
    logError("whatsapp.challenge", error, { inviteeId: input.inviteeId });
  }
}

/** Beri tahu host bahwa ada permintaan bergabung baru. */
export async function notifyCommunityJoinRequestViaWhatsapp(input: {
  hostId: string;
  playerName: string;
  communityName: string;
}): Promise<void> {
  try {
    const message = buildCommunityJoinRequestMessage({
      playerName: input.playerName,
      communityName: input.communityName,
      appUrl: SITE_URL,
    });
    await enqueueForUser({
      userId: input.hostId,
      type: "community_join_request",
      body: message,
      relatedType: "community",
    });
  } catch (error) {
    logError("whatsapp.community_join_request", error, { hostId: input.hostId });
  }
}

/** Beri tahu pemain setelah host memutuskan permintaan bergabung. */
export async function notifyCommunityJoinDecisionViaWhatsapp(input: {
  playerId: string;
  playerName: string;
  communityId: string;
  communityName: string;
  approved: boolean;
}): Promise<void> {
  try {
    const message = buildCommunityJoinDecisionMessage({
      playerName: input.playerName,
      communityName: input.communityName,
      approved: input.approved,
      appUrl: SITE_URL,
      communityId: input.communityId,
    });
    await enqueueForUser({
      userId: input.playerId,
      type: "community_join_decision",
      body: message,
      relatedType: "community",
      relatedId: input.communityId,
    });
  } catch (error) {
    logError("whatsapp.community_join_decision", error, { playerId: input.playerId });
  }
}

/**
 * Beri tahu lawan bahwa hasil pertandingan sudah dikirim dan menunggu
 * konfirmasi/sanggahan 24 jam. Hanya dipanggil bila hook hasil sudah ada.
 */
export async function notifyResultSubmittedViaWhatsapp(input: {
  recipientIds: string[];
  matchId: string;
  matchTitle: string;
}): Promise<void> {
  const message = buildResultSubmittedWhatsappMessage({
    matchTitle: input.matchTitle,
    appUrl: SITE_URL,
    matchId: input.matchId,
  });
  await Promise.all(
    input.recipientIds.map((userId) =>
      enqueueForUser({
        userId,
        type: "result_submitted",
        body: message,
        relatedType: "match",
        relatedId: input.matchId,
      })
    )
  );
}

/**
 * Cek apakah service role tersedia (dibutuhkan outbox untuk membaca nomor
 * penerima). Dipakai halaman admin untuk menampilkan peringatan.
 */
export function hasWhatsappAdminAccess(): boolean {
  return Boolean(createAdminClient());
}
