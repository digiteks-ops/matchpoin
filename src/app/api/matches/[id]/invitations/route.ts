import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import {
  listMatchInvitations,
  sendMatchInvitations,
} from "@/lib/services/match-invite-service";
import { getWhatsappProviderKind } from "@/lib/notifications/whatsapp-sender";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Daftar undangan + status (khusus pembuat pertandingan). */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk melihat undangan." },
      { status: 401 }
    );
  }

  try {
    const invitations = await listMatchInvitations(params.id, user.id);
    return NextResponse.json({
      success: true,
      invitations,
      // UI memakai ini untuk menampilkan tautan wa.me saat gateway nonaktif.
      provider: getWhatsappProviderKind(),
    });
  } catch (error) {
    logError("invite.list", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(error, "Gagal memuat undangan.") },
      { status: 400 }
    );
  }
}

/** Kirim undangan ke pemain terpilih (satu klik). */
export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk mengundang pemain." },
      { status: 401 }
    );
  }

  let body: {
    targetRating?: unknown;
    minRating?: unknown;
    maxRating?: unknown;
    selectedUserIds?: unknown;
    communityOnly?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const selectedUserIds = Array.isArray(body.selectedUserIds)
    ? body.selectedUserIds.filter((id): id is string => typeof id === "string")
    : [];
  if (selectedUserIds.length === 0) {
    return NextResponse.json(
      { success: false, message: "Pilih minimal satu pemain." },
      { status: 400 }
    );
  }

  try {
    const result = await sendMatchInvitations({
      matchId: params.id,
      creatorId: user.id,
      targetRating: body.targetRating,
      selectedUserIds,
      communityOnly: body.communityOnly === true,
      minRating:
        body.minRating === undefined || body.minRating === null ? null : Number(body.minRating),
      maxRating:
        body.maxRating === undefined || body.maxRating === null ? null : Number(body.maxRating),
    });
    return NextResponse.json({
      success: true,
      message:
        result.provider === "wame"
          ? `${result.created} undangan dibuat. Gateway WhatsApp nonaktif, kirim manual lewat tombol WhatsApp.`
          : `${result.created} undangan dibuat, ${result.queued} masuk antrean WhatsApp.`,
      ...result,
    });
  } catch (error) {
    logError("invite.send", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(error, "Gagal mengirim undangan.") },
      { status: 400 }
    );
  }
}
