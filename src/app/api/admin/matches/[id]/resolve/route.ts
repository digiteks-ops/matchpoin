import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import { adminResolveMatch, type AdminMatchAction } from "@/lib/services/rating-service";

export const dynamic = "force-dynamic";

/**
 * Keputusan admin atas hasil pertandingan (Phase 4 PART 3).
 *
 * - confirm: mengonfirmasi hasil yang menunggu/disanggah.
 * - void: membatalkan pertandingan + membalik rating yang sudah diterapkan.
 * - change_winner: mengganti pemenang (skor wajib diisi) + rating dihitung ulang.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const guard = await requireApiRole("admin");
  if (guard instanceof NextResponse) return guard;

  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    winnerTeam?: number;
    team1Score?: number;
    team2Score?: number;
    reason?: string;
  };

  const action = body.action;
  if (action !== "confirm" && action !== "void" && action !== "change_winner") {
    return NextResponse.json(
      { success: false, message: "Keputusan admin tidak valid." },
      { status: 400 }
    );
  }

  const winnerTeam = body.winnerTeam === 1 || body.winnerTeam === 2 ? body.winnerTeam : null;
  const team1Score =
    typeof body.team1Score === "number" && Number.isFinite(body.team1Score) ? body.team1Score : null;
  const team2Score =
    typeof body.team2Score === "number" && Number.isFinite(body.team2Score) ? body.team2Score : null;

  if (action === "void" && !body.reason?.trim()) {
    return NextResponse.json(
      { success: false, message: "Alasan pembatalan wajib diisi." },
      { status: 400 }
    );
  }

  try {
    const result = await adminResolveMatch(params.id, guard.session.user.id, {
      action: action as AdminMatchAction,
      winnerTeam,
      team1Score,
      team2Score,
      reason: body.reason ?? null,
    });
    return NextResponse.json(result);
  } catch (error) {
    logError("admin.match.resolve", error, { matchId: params.id, action });
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Keputusan admin gagal diproses."),
      },
      { status: 400 }
    );
  }
}
