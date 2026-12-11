import "server-only";
import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  MatchDeleteError,
  MATCH_DELETE_TITLE_MAX,
  deleteMatch,
  normalizeDeleteReason,
} from "@/lib/services/match-delete-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * DELETE /api/admin/matches/[id]
 *
 * Super Admin menghapus pertandingan yang dicurigai (mis. skor dimanipulasi,
 * hasil ganda, atau data uji). Alasan wajib diisi karena tindakan ini menghapus
 * baris permanen dan mengubah riwayat MPR/EXP pemain.
 *
 * Body opsional: { confirmTitle?: string, reason: string }
 *   confirmTitle harus sama dengan judul pertandingan (dialog UI meminta admin
 *   mengetiknya) — lapisan pengaman tambahan terhadap salah klik.
 */
export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const guard = await requireApiRole("super_admin");
  if (guard instanceof NextResponse) return guard;

  const body = (await request.json().catch(() => ({}))) as {
    reason?: unknown;
    confirmTitle?: unknown;
  };

  const reason = normalizeDeleteReason(body.reason);
  if (!reason) {
    return NextResponse.json(
      { success: false, message: "Alasan penghapusan wajib diisi." },
      { status: 400 }
    );
  }

  const confirmTitle =
    typeof body.confirmTitle === "string"
      ? body.confirmTitle.trim().slice(0, MATCH_DELETE_TITLE_MAX)
      : "";

  try {
    const result = await deleteMatch(guard.session.user.id, params.id, reason, {
      confirmTitle: confirmTitle || null,
    });
    return NextResponse.json({
      success: true,
      ...result,
      message: "Pertandingan dihapus permanen.",
    });
  } catch (error) {
    const status = error instanceof MatchDeleteError ? error.status : 500;
    if (status >= 500) {
      logError("admin.match.delete", error, { matchId: params.id });
    }
    const message =
      error instanceof MatchDeleteError
        ? error.message
        : "Pertandingan gagal dihapus. Coba lagi.";
    return NextResponse.json({ success: false, message }, { status });
  }
}