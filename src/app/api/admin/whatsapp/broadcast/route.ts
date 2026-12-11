import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { sendBroadcast, type BroadcastInput } from "@/lib/notifications/broadcast-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function parseInput(body: unknown): BroadcastInput {
  const source = (body ?? {}) as Record<string, unknown>;
  return {
    mode: typeof source.mode === "string" ? source.mode : null,
    message: typeof source.message === "string" ? source.message : null,
    communityIds: Array.isArray(source.communityIds) ? source.communityIds : [],
    ratingMin: source.ratingMin,
    ratingMax: source.ratingMax,
  };
}

/**
 * POST /api/admin/whatsapp/broadcast
 *
 * Antrekan broadcast WhatsApp. Hanya Super Admin. Pesan masuk `whatsapp_outbox`
 * lalu dicicil `processOutbox`; opt-out dan nomor kosong otomatis dilewati.
 */
export async function POST(request: Request) {
  const auth = await requireApiRole("super_admin");
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await sendBroadcast(auth.session.user.id, parseInput(body));
    const message = result.gatewayActive
      ? `Broadcast masuk antrean: ${result.queued} pesan siap dikirim.`
      : "Gateway WhatsApp belum aktif. Broadcast tidak dapat diantrekan.";
    return NextResponse.json({ success: true, message, ...result });
  } catch (error) {
    logError("admin.whatsapp.broadcast.send", error);
    const message = error instanceof Error ? error.message : "Gagal mengirim broadcast.";
    return NextResponse.json({ success: false, message }, { status: 400 });
  }
}
