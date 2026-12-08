import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import {
  HostRecordError,
  updateHostMatchScore,
  type HostScoreUpdateInput,
} from "@/lib/services/host-record-service";

export const dynamic = "force-dynamic";

/**
 * Mengubah skor match Mexicano yang sudah tersimpan.
 *
 * Hanya host pencatat dan hanya selama hasil masih `pending`. Susunan pemain
 * tidak diubah, jadi tidak ada risiko match berpindah tim.
 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const guard = await requireApiRole("host");
  if (guard instanceof NextResponse) return guard;

  let body: { team1Score?: unknown; team2Score?: unknown; winnerTeam?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const team1Score = Number(body.team1Score);
  const team2Score = Number(body.team2Score);
  const winnerTeam = Number(body.winnerTeam);
  if (winnerTeam !== 1 && winnerTeam !== 2) {
    return NextResponse.json(
      { success: false, message: "Pemenang pertandingan tidak valid." },
      { status: 400 }
    );
  }

  const input: HostScoreUpdateInput = {
    team1Score,
    team2Score,
    winnerTeam,
  };

  try {
    const result = await updateHostMatchScore(guard.session.user.id, params.id, input);
    return NextResponse.json({
      success: true,
      ...result,
      message: "Skor diperbarui dan menunggu konfirmasi ulang pemain.",
    });
  } catch (error) {
    const status = error instanceof HostRecordError ? error.status : 500;
    if (status >= 500) {
      logError("host.score.route", error, {
        hostId: guard.session.user.id,
        matchId: params.id,
      });
    }
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Skor gagal diperbarui."),
      },
      { status }
    );
  }
}