import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import { retryMatchInvitation } from "@/lib/services/match-invite-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Ulangi undangan yang gagal (khusus pembuat pertandingan). */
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
      { success: false, message: "Masuk untuk mengulang undangan." },
      { status: 401 }
    );
  }

  let body: { invitationId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }
  const invitationId = typeof body.invitationId === "string" ? body.invitationId : "";

  try {
    const invitations = await retryMatchInvitation({
      matchId: params.id,
      creatorId: user.id,
      invitationId,
    });
    return NextResponse.json({
      success: true,
      message: "Undangan dimasukkan kembali ke antrean.",
      invitations,
    });
  } catch (error) {
    logError("invite.retry", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(error, "Gagal mengulang undangan.") },
      { status: 400 }
    );
  }
}
