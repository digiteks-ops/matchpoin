import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { attachCommunityToMatch } from "@/lib/services/match-service";
import { logError, safeApiErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** Pasang komunitas ke pertandingan yang sudah dibuat (khusus penyelenggara). */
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
      { success: false, message: "Masuk untuk memasang komunitas." },
      { status: 401 }
    );
  }

  let body: { communityId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const communityId = typeof body.communityId === "string" ? body.communityId.trim() : "";
  if (!communityId) {
    return NextResponse.json(
      { success: false, message: "Pilih komunitas terlebih dahulu." },
      { status: 400 }
    );
  }

  try {
    const result = await attachCommunityToMatch(params.id, user.id, communityId);
    return NextResponse.json({
      success: true,
      message: "Komunitas berhasil dipasang.",
      ...result,
    });
  } catch (error) {
    logError("match.community.attach", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Gagal memasang komunitas."),
      },
      { status: 400 }
    );
  }
}