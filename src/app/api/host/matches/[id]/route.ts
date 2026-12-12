import "server-only";
import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  MatchDeleteError,
  deleteMatch,
  normalizeDeleteReason,
} from "@/lib/services/match-delete-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * DELETE /api/host/matches/[id]
 *
 * Host menghapus pertandingan yang ia buat sendiri. Kebijakan ditegakkan di RPC
 * `admin_delete_match`: selain Super Admin hanya organizer match, dan hanya bila
 * match bukan match turnamen serta tidak punya hasil yang sudah `confirmed`,
 * `under_review`, atau `disputed`. Hasil yang masih `pending` boleh dihapus
 * bersama draft match-nya. Hasil final harus dibatalkan lewat alur admin.
 *
 * Body opsional: { reason?: string }
 */
export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const guard = await requireApiRole("host");
  if (guard instanceof NextResponse) return guard;

  const body = (await request.json().catch(() => ({}))) as { reason?: unknown };

  try {
    const result = await deleteMatch(
      guard.session.user.id,
      params.id,
      normalizeDeleteReason(body.reason)
    );
    return NextResponse.json({
      success: true,
      ...result,
      message: "Pertandingan dihapus.",
    });
  } catch (error) {
    const status = error instanceof MatchDeleteError ? error.status : 500;
    if (status >= 500) {
      logError("host.match.delete", error, { matchId: params.id });
    }
    const message =
      error instanceof MatchDeleteError
        ? error.message
        : "Pertandingan gagal dihapus. Coba lagi.";
    return NextResponse.json({ success: false, message }, { status });
  }
}