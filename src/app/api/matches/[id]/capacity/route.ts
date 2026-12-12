import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { updateMatchCapacity } from "@/lib/services/match-service";
import { logError, safeApiErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** Ubah jumlah pemain (kapasitas) Open Match setelah dibuat. Khusus host. */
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
      { success: false, message: "Masuk untuk mengubah jumlah pemain." },
      { status: 401 }
    );
  }

  let body: { capacity?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const capacity = Number(body.capacity);
  if (!Number.isInteger(capacity) || capacity < 1) {
    return NextResponse.json(
      { success: false, message: "Jumlah pemain tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await updateMatchCapacity(params.id, user.id, capacity);
    return NextResponse.json({
      success: true,
      message: `Jumlah pemain diubah menjadi ${result.maxPlayers}.`,
      ...result,
    });
  } catch (error) {
    logError("match.capacity.update", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Gagal mengubah jumlah pemain."),
      },
      { status: 400 }
    );
  }
}
