import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";
import {
  OUTBOX_BATCH_LIMIT,
  OUTBOX_DELAY_MAX_MS,
  OUTBOX_DELAY_MIN_MS,
  OUTBOX_MAX_ATTEMPTS,
  WA_MAX_FAILURES_PER_NUMBER,
  WA_MAX_GLOBAL_PER_HOUR,
  WA_MAX_PER_CREATOR_PER_DAY,
  maskWhatsappNumber,
  normalizeWhatsappNumber,
} from "./whatsapp-core.mjs";
import { getWhatsappProviderKind, sendWhatsappViaProvider } from "./whatsapp-sender";

/**
 * Antrean WhatsApp. Pesan tidak dikirim saat request pembuat; ia masuk
 * `whatsapp_outbox` lalu diproses bertahap oleh UI (progress "Mengirim 3/12...")
 * atau cron sebagai jaring pengaman.
 */

export type OutboxStatus = "queued" | "sending" | "sent" | "failed";

export interface EnqueueInput {
  userId: string;
  type: string;
  body: string;
  createdBy?: string | null;
  relatedType?: string | null;
  relatedId?: string | null;
}

export interface EnqueueResult {
  queued: boolean;
  /** Alasan bila tidak masuk antrean (untuk log/UI internal). */
  reason?: string;
  id?: string;
}

export interface ProcessOutboxResult {
  enabled: boolean;
  provider: "gowa" | "legacy" | "wame";
  processed: number;
  sent: number;
  failed: number;
  remaining: number;
  rateLimited?: boolean;
}

function admin() {
  return createAdminClient();
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomDelayMs(): number {
  const span = OUTBOX_DELAY_MAX_MS - OUTBOX_DELAY_MIN_MS;
  return OUTBOX_DELAY_MIN_MS + Math.floor(Math.random() * (span + 1));
}

interface RecipientState {
  phone: string | null;
  optOut: boolean;
}

/** Nomor + status opt-out penerima. Service role karena baris milik orang lain. */
export async function getWhatsappRecipient(userId: string): Promise<RecipientState> {
  const client = admin();
  if (!client || !isUuid(userId)) return { phone: null, optOut: false };
  try {
    const { data, error } = await client
      .from("users")
      .select("phone, wa_opt_out")
      .eq("id", userId)
      .maybeSingle();
    if (error) {
      logError("whatsapp.outbox.recipient", error, { userId });
      return { phone: null, optOut: false };
    }
    const row = data as { phone?: string | null; wa_opt_out?: boolean | null } | null;
    return {
      phone: normalizeWhatsappNumber(row?.phone ?? "") || null,
      optOut: Boolean(row?.wa_opt_out),
    };
  } catch (error) {
    logError("whatsapp.outbox.recipient", error, { userId });
    return { phone: null, optOut: false };
  }
}

async function countRows(since: Date, createdBy?: string): Promise<number> {
  const client = admin();
  if (!client) return 0;
  let query = client
    .from("whatsapp_outbox")
    .select("id", { count: "exact", head: true })
    .gte("created_at", since.toISOString());
  if (createdBy) query = query.eq("created_by", createdBy);
  const { count, error } = await query;
  if (error) {
    logError("whatsapp.outbox.count", error, { createdBy });
    return 0;
  }
  return count ?? 0;
}

async function countRecentFailures(userId: string): Promise<number> {
  const client = admin();
  if (!client) return 0;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const { count, error } = await client
    .from("whatsapp_outbox")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("status", "failed")
    .gte("created_at", since.toISOString());
  if (error) return 0;
  return count ?? 0;
}

/**
 * Sisa kuota kirim pembuat hari ini (24 jam terakhir). Dipakai UI sebelum
 * membuat undangan agar tidak membuat baris yang langsung gagal.
 */
export async function getCreatorRemainingQuota(creatorId: string): Promise<number> {
  if (!isUuid(creatorId)) return 0;
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const used = await countRows(dayAgo, creatorId);
  return Math.max(0, WA_MAX_PER_CREATOR_PER_DAY - used);
}

/**
 * Masukkan satu pesan ke antrean. Menghormati opt-out, nomor tidak sah, dan
 * batas per pembuat (30/24 jam) + global (60/jam).
 */
export async function enqueueWhatsappMessage(input: EnqueueInput): Promise<EnqueueResult> {
  const client = admin();
  if (!client) return { queued: false, reason: "service-role-tidak-aktif" };
  if (!isUuid(input.userId)) return { queued: false, reason: "penerima-tidak-valid" };
  if (!input.body.trim()) return { queued: false, reason: "pesan-kosong" };

  // Tanpa gateway aktif, antrean tidak akan pernah diproses. Jangan membuat
  // baris `queued` yang menggantung; undangan tetap tersedia di inbox aplikasi
  // dan host memakai tautan wa.me manual.
  if (getWhatsappProviderKind() === "wame") {
    return { queued: false, reason: "gateway-nonaktif" };
  }

  const recipient = await getWhatsappRecipient(input.userId);
  if (!recipient.phone) return { queued: false, reason: "nomor-tidak-ada" };
  if (recipient.optOut) return { queued: false, reason: "opt-out" };
  if ((await countRecentFailures(input.userId)) >= WA_MAX_FAILURES_PER_NUMBER) {
    return { queued: false, reason: "nomor-bermasalah" };
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  if (input.createdBy && (await countRows(dayAgo, input.createdBy)) >= WA_MAX_PER_CREATOR_PER_DAY) {
    return { queued: false, reason: "batas-harian-pembuat" };
  }
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  if ((await countRows(hourAgo)) >= WA_MAX_GLOBAL_PER_HOUR) {
    return { queued: false, reason: "batas-global-per-jam" };
  }

  const { data, error } = await client
    .from("whatsapp_outbox")
    .insert({
      user_id: input.userId,
      created_by: input.createdBy ?? null,
      type: input.type,
      body: input.body,
      status: "queued",
      related_type: input.relatedType ?? null,
      related_id: input.relatedId ?? null,
    })
    .select("id")
    .single();

  if (error || !data) {
    logError("whatsapp.outbox.enqueue", error, { userId: input.userId, type: input.type });
    return { queued: false, reason: "gagal-antre" };
  }
  return { queued: true, id: (data as { id: string }).id };
}

/**
 * Antrekan satu pesan broadcast (khusus Super Admin).
 *
 * Berbeda dari `enqueueWhatsappMessage`, broadcast TIDAK terkena batas
 * 30/pembuat/24 jam karena kampanye memang menyasar banyak penerima sekaligus.
 * Yang tetap dihormati: opt-out, nomor kosong, nomor bermasalah, dan batas
 * global 60/jam (dicek di lapisan pemanggil agar bisa mencicil). Pengiriman
 * tetap dicicil `processOutbox` dengan jeda 3–8 detik, sehingga aman bagi nomor.
 */
export async function enqueueBroadcastMessage(input: {
  userId: string;
  body: string;
  createdBy: string;
}): Promise<EnqueueResult> {
  const client = admin();
  if (!client) return { queued: false, reason: "service-role-tidak-aktif" };
  if (!isUuid(input.userId)) return { queued: false, reason: "penerima-tidak-valid" };
  if (!input.body.trim()) return { queued: false, reason: "pesan-kosong" };

  if (getWhatsappProviderKind() === "wame") {
    return { queued: false, reason: "gateway-nonaktif" };
  }

  const recipient = await getWhatsappRecipient(input.userId);
  if (!recipient.phone) return { queued: false, reason: "nomor-tidak-ada" };
  if (recipient.optOut) return { queued: false, reason: "opt-out" };
  if ((await countRecentFailures(input.userId)) >= WA_MAX_FAILURES_PER_NUMBER) {
    return { queued: false, reason: "nomor-bermasalah" };
  }

  const { data, error } = await client
    .from("whatsapp_outbox")
    .insert({
      user_id: input.userId,
      created_by: isUuid(input.createdBy) ? input.createdBy : null,
      type: "broadcast",
      body: input.body,
      status: "queued",
      related_type: "broadcast",
      related_id: null,
    })
    .select("id")
    .single();

  if (error || !data) {
    logError("whatsapp.outbox.broadcast_enqueue", error, { userId: input.userId });
    return { queued: false, reason: "gagal-antre" };
  }
  return { queued: true, id: (data as { id: string }).id };
}

async function recoverStaleSending(): Promise<void> {
  const client = admin();
  if (!client) return;
  const cutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { error } = await client
    .from("whatsapp_outbox")
    .update({ status: "queued" })
    .eq("status", "sending")
    .lt("claimed_at", cutoff);
  if (error) logError("whatsapp.outbox.recover", error);
}

async function countQueued(): Promise<number> {
  const client = admin();
  if (!client) return 0;
  const { count, error } = await client
    .from("whatsapp_outbox")
    .select("id", { count: "exact", head: true })
    .eq("status", "queued");
  if (error) return 0;
  return count ?? 0;
}

/**
 * Sisa kuota global per jam (60/jam). Dipakai broadcast untuk mencicil kampanye
 * besar agar tidak melewati batas pengiriman WhatsApp.
 */
export async function getRemainingGlobalQuota(): Promise<number> {
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const used = await countRows(hourAgo);
  return Math.max(0, WA_MAX_GLOBAL_PER_HOUR - used);
}

interface OutboxRow {
  id: string;
  user_id: string | null;
  attempts: number;
  type: string;
  related_type: string | null;
  related_id: string | null;
}

/** Sinkronkan status undangan setelah outbox terkirim/gagal permanen. */
async function markInvitation(row: OutboxRow, status: "sent" | "failed"): Promise<void> {
  if (row.related_type !== "match_invitation" || !row.related_id) return;
  const client = admin();
  if (!client) return;
  const patch =
    status === "sent"
      ? { status: "sent", sent_at: new Date().toISOString() }
      : { status: "failed" };
  const { error } = await client
    .from("match_invitations")
    .update(patch)
    .eq("id", row.related_id)
    .eq("status", "queued");
  if (error) logError("whatsapp.outbox.invitation", error, { id: row.related_id });
}

/**
 * Proses sebagian antrean. Setiap panggilan mengambil maksimum
 * OUTBOX_BATCH_LIMIT baris, memberi jeda acak 3–8 detik antar pesan, dan
 * mengembalikan sisa antrean supaya UI bisa memanggil lagi sampai kosong.
 */
export async function processOutbox(limit = OUTBOX_BATCH_LIMIT): Promise<ProcessOutboxResult> {
  const provider = getWhatsappProviderKind();
  const batch = Math.min(Math.max(limit, 1), OUTBOX_BATCH_LIMIT);
  const base: ProcessOutboxResult = {
    enabled: provider !== "wame",
    provider,
    processed: 0,
    sent: 0,
    failed: 0,
    remaining: await countQueued(),
  };
  if (provider === "wame") return base;

  const client = admin();
  if (!client) return base;

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  if ((await countRows(hourAgo)) >= WA_MAX_GLOBAL_PER_HOUR) {
    return { ...base, rateLimited: true };
  }

  await recoverStaleSending();

  const { data, error } = await client.rpc("claim_whatsapp_outbox", { p_limit: batch });
  if (error) {
    logError("whatsapp.outbox.claim", error);
    return base;
  }
  const rows = (data ?? []) as OutboxRow[];

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    base.processed += 1;

    const fail = async (reason: string, retryable = false) => {
      // Kegagalan sementara (gateway mati/timeout) tidak boleh membuat baris
      // gagal permanen atau memicu blokir 24 jam untuk nomor penerima.
      const permanent = !retryable && row.attempts >= OUTBOX_MAX_ATTEMPTS;
      const { error: updateError } = await client
        .from("whatsapp_outbox")
        .update({
          status: permanent ? "failed" : "queued",
          last_error: reason.slice(0, 120),
        })
        .eq("id", row.id);
      if (updateError) logError("whatsapp.outbox.fail", updateError, { id: row.id });
      if (permanent) {
        base.failed += 1;
        await markInvitation(row, "failed");
      }
    };

    if (!row.user_id) {
      await fail("penerima-kosong");
    } else {
      const recipient = await getWhatsappRecipient(row.user_id);
      if (!recipient.phone) {
        await fail("nomor-tidak-ada");
      } else if (recipient.optOut) {
        await fail("opt-out");
      } else {
        const { data: bodyRow } = await client
          .from("whatsapp_outbox")
          .select("body")
          .eq("id", row.id)
          .maybeSingle();
        const body = (bodyRow as { body?: string } | null)?.body ?? "";
        const result = await sendWhatsappViaProvider(recipient.phone, body);
        if (result.sent) {
          const { error: updateError } = await client
            .from("whatsapp_outbox")
            .update({ status: "sent", sent_at: new Date().toISOString(), last_error: null })
            .eq("id", row.id);
          if (updateError) logError("whatsapp.outbox.sent", updateError, { id: row.id });
          base.sent += 1;
          await markInvitation(row, "sent");
        } else {
          await fail(result.reason ?? "gagal-kirim", result.retryable === true);
        }
      }
    }

    if (index < rows.length - 1) {
      await sleep(randomDelayMs());
    }
  }

  base.remaining = await countQueued();
  return base;
}

export interface OutboxStats {
  queued: number;
  sending: number;
  sent: number;
  failed: number;
  lastErrors: Array<{ id: string; type: string; error: string | null; createdAt: string }>;
}

export async function getOutboxStats(): Promise<OutboxStats> {
  const client = admin();
  const empty: OutboxStats = { queued: 0, sending: 0, sent: 0, failed: 0, lastErrors: [] };
  if (!client) return empty;

  const statuses: OutboxStatus[] = ["queued", "sending", "sent", "failed"];
  const counts = await Promise.all(
    statuses.map(async (status) => {
      const { count } = await client
        .from("whatsapp_outbox")
        .select("id", { count: "exact", head: true })
        .eq("status", status);
      return count ?? 0;
    })
  );

  const { data } = await client
    .from("whatsapp_outbox")
    .select("id, type, last_error, created_at")
    .eq("status", "failed")
    .order("created_at", { ascending: false })
    .limit(5);

  return {
    queued: counts[0],
    sending: counts[1],
    sent: counts[2],
    failed: counts[3],
    lastErrors: ((data ?? []) as Array<{
      id: string;
      type: string;
      last_error: string | null;
      created_at: string;
    }>).map((row) => ({
      id: row.id,
      type: row.type,
      error: row.last_error,
      createdAt: row.created_at,
    })),
  };
}

/** Kembalikan baris gagal ke antrean (tombol "Coba lagi"). */
export async function retryOutboxRow(id: string): Promise<boolean> {
  const client = admin();
  if (!client || !isUuid(id)) return false;
  const { error } = await client
    .from("whatsapp_outbox")
    .update({ status: "queued", attempts: 0, last_error: null })
    .eq("id", id)
    .eq("status", "failed");
  if (error) {
    logError("whatsapp.outbox.retry", error, { id });
    return false;
  }
  return true;
}

/** Nomor tersamarkan untuk daftar undangan (tidak pernah nomor lengkap). */
export async function getMaskedRecipientPhone(userId: string): Promise<string | null> {
  const { phone } = await getWhatsappRecipient(userId);
  return phone ? maskWhatsappNumber(phone) : null;
}
