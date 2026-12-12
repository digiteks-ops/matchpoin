import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import { sendAutoMatchInvitations } from "@/lib/services/match-invite-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/matches/[id]/invitations/auto
 *
 * Undangan 1 klik: undang semua pemain yang MPR-nya sesuai rentang yang
 * diisi host saat membuat pertandingan. Hanya pembuat pertandingan.
 */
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

  let body: { minRating?: unknown; maxRating?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  try {
    const result = await sendAutoMatchInvitations({
      matchId: params.id,
      creatorId: user.id,
      minRating:
        body.minRating === undefined || body.minRating === null ? null : Number(body.minRating),
      maxRating:
        body.maxRating === undefined || body.maxRating === null ? null : Number(body.maxRating),
    });

    if (result.candidates === 0) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Tidak ada kandidat yang bisa diundang: pemain dalam rentang MPR pertandingan sudah diundang, tanpa nomor WhatsApp, atau opt-out.",
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message:
        result.provider === "wame"
          ? `${result.created} undangan dibuat. Gateway WhatsApp nonaktif, kirim manual lewat tombol WhatsApp.`
          : `${result.created} undangan dibuat, ${result.queued} masuk antrean WhatsApp.`,
      ...result,
    });
  } catch (error) {
    logError("invite.auto", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(error, "Gagal mengirim undangan.") },
      { status: 400 }
    );
  }
}