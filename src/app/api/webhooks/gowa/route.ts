import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";
import {
  isWhatsappStopCommand,
  normalizeWhatsappNumber,
} from "@/lib/notifications/whatsapp-core.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Webhook masuk dari GOWA. Hanya dipakai untuk opt-out: pesan "BERHENTI"/"STOP"
 * menandai `users.wa_opt_out = true` untuk nomor pengirim.
 *
 * Bentuk payload GOWA dapat berbeda antar versi, jadi teks dan pengirim dibaca
 * dari beberapa kemungkinan lokasi. `GOWA_WEBHOOK_SECRET` wajib di produksi:
 * permintaan harus membawa secret yang sama (query `?secret=`, header
 * `x-webhook-secret`, atau `Authorization: Bearer`). Bila secret belum diatur
 * saat produksi, semua permintaan ditolak.
 */

function verifySecret(request: Request): boolean {
  const secret = process.env.GOWA_WEBHOOK_SECRET?.trim();
  if (!secret) return process.env.NODE_ENV !== "production";
  const url = new URL(request.url);
  if (url.searchParams.get("secret") === secret) return true;
  if (request.headers.get("x-webhook-secret") === secret) return true;
  if (request.headers.get("authorization") === `Bearer ${secret}`) return true;
  return false;
}

function pickString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function extractText(body: Record<string, unknown>): string | null {
  const candidates: unknown[] = [
    body.body,
    body.text,
    body.message,
    body.content,
    (body.payload as Record<string, unknown> | undefined)?.body,
    (body.payload as Record<string, unknown> | undefined)?.text,
    (body.data as Record<string, unknown> | undefined)?.body,
    (body.data as Record<string, unknown> | undefined)?.text,
  ];
  for (const candidate of candidates) {
    const text = pickString(candidate);
    if (text) return text;
  }
  return null;
}

function extractSender(body: Record<string, unknown>): string | null {
  const payload = (body.payload ?? {}) as Record<string, unknown>;
  const data = (body.data ?? {}) as Record<string, unknown>;
  const candidates: unknown[] = [
    body.from,
    body.sender,
    body.chat_id,
    body.phone,
    payload.from,
    payload.sender,
    payload.chat_id,
    payload.author,
    payload.phone,
    data.from,
    data.sender,
    data.chat_id,
  ];
  for (const candidate of candidates) {
    const raw = pickString(candidate);
    if (!raw) continue;
    const digits = raw.replace(/@.*$/, "").replace(/[^0-9]/g, "");
    const normalized = normalizeWhatsappNumber(digits);
    if (normalized) return normalized;
  }
  return null;
}

export async function POST(request: Request) {
  if (!verifySecret(request)) {
    return NextResponse.json({ success: false, message: "Tidak diizinkan." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed = (await request.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json({ success: true, ignored: true });
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ success: true, ignored: true });
  }

  const text = extractText(body);
  if (!text || !isWhatsappStopCommand(text)) {
    return NextResponse.json({ success: true, ignored: true });
  }

  const sender = extractSender(body);
  if (!sender) {
    return NextResponse.json({ success: true, ignored: true });
  }

  const admin = createAdminClient();
  if (!admin) {
    logError("webhook.gowa", new Error("service-role-tidak-aktif"));
    return NextResponse.json({ success: false }, { status: 500 });
  }

  const local = `0${sender.slice(2)}`;
  const { data, error } = await admin
    .from("users")
    .select("id")
    .or(`phone.eq.${sender},phone.eq.${local}`)
    .limit(1);
  if (error) {
    logError("webhook.gowa.lookup", error);
    return NextResponse.json({ success: false }, { status: 500 });
  }

  const userId = (data?.[0] as { id?: string } | undefined)?.id;
  if (!userId) {
    return NextResponse.json({ success: true, ignored: true });
  }

  const { error: updateError } = await admin
    .from("users")
    .update({ wa_opt_out: true })
    .eq("id", userId);
  if (updateError) {
    logError("webhook.gowa.opt_out", updateError, { userId });
    return NextResponse.json({ success: false }, { status: 500 });
  }

  return NextResponse.json({ success: true, optOut: true });
}
