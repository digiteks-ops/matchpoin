import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { updateFixedPartnerPairs } from "@/lib/services/match-service";
import { logError, safeApiErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** Ubah pasangan tetap (Fix Partner) Open Match ganda setelah dibuat. Khusus host. */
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
      { success: false, message: "Masuk untuk mengubah pasangan tetap." },
      { status: 401 }
    );
  }

  let body: { pairs?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  if (!Array.isArray(body.pairs)) {
    return NextResponse.json(
      { success: false, message: "Daftar pasangan tetap tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await updateFixedPartnerPairs(params.id, user.id, body.pairs);
    return NextResponse.json({
      success: true,
      message:
        result.pairs.length > 0
          ? `Pasangan tetap disimpan (${result.pairs.length} pasangan).`
          : "Pasangan tetap dikosongkan.",
      pairs: result.pairs,
    });
  } catch (error) {
    logError("match.fixed_pairs.update", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Gagal menyimpan pasangan tetap."),
      },
      { status: 400 }
    );
  }
}