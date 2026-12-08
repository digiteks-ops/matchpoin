import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { removeMatchParticipant } from "@/lib/services/match-service";
import { logError, safeApiErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

/**
 * Mengeluarkan pemain yang sudah terdaftar dari pertandingan (khusus host).
 * Slot pemain tersebut terbuka lagi dan pertandingan penuh kembali menjadi
 * `open`.
 */
export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json(
      { success: false, message: "Harus masuk untuk menghapus pemain." },
      { status: 401 }
    );
  }

  let payload: { participantUserId?: string };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json(
      { success: false, message: "Payload tidak valid JSON." },
      { status: 400 }
    );
  }

  if (!payload.participantUserId) {
    return NextResponse.json(
      { success: false, message: "participantUserId diperlukan." },
      { status: 400 }
    );
  }

  try {
    await removeMatchParticipant(params.id, user.id, payload.participantUserId);
    return NextResponse.json({ success: true, message: "Pemain dihapus dari pertandingan." });
  } catch (err: unknown) {
    const message = safeApiErrorMessage(err, "Gagal menghapus pemain.");
    logError("match.remove_player", err, {
      matchId: params.id,
      participantUserId: payload.participantUserId,
    });
    return NextResponse.json({ success: false, message }, { status: 400 });
  }
}