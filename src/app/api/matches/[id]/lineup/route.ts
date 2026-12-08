import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { updateMatchLineup } from "@/lib/services/match-service";
import { logError, safeApiErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** Susun ulang tim pemain terkonfirmasi (khusus penyelenggara). */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk mengubah susunan pemain." },
      { status: 401 }
    );
  }

  let body: { assignments?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const assignments = Array.isArray(body.assignments)
    ? body.assignments
        .map((item) => {
          const row = (item ?? {}) as { userId?: unknown; team?: unknown };
          const userId = typeof row.userId === "string" ? row.userId.trim() : "";
          const team = Number(row.team);
          if (!userId || (team !== 1 && team !== 2)) return null;
          return { userId, team: team as 1 | 2 };
        })
        .filter((item): item is { userId: string; team: 1 | 2 } => item !== null)
    : [];

  if (assignments.length === 0) {
    return NextResponse.json(
      { success: false, message: "Pilih pemain yang akan dipindahkan." },
      { status: 400 }
    );
  }

  try {
    const result = await updateMatchLineup(params.id, user.id, assignments);
    return NextResponse.json({
      success: true,
      message: "Susunan pemain diperbarui.",
      ...result,
    });
  } catch (error) {
    logError("match.lineup.update", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Gagal mengubah susunan pemain."),
      },
      { status: 400 }
    );
  }
}