import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import { previewInvitations } from "@/lib/services/match-invite-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Pratinjau kandidat undangan untuk satu rating target. */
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

  let body: {
    targetRating?: unknown;
    minRating?: unknown;
    maxRating?: unknown;
    communityOnly?: unknown;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const preview = await previewInvitations({
      matchId: params.id,
      creatorId: user.id,
      targetRating: body.targetRating,
      minRating:
        body.minRating === undefined || body.minRating === null ? null : Number(body.minRating),
      maxRating:
        body.maxRating === undefined || body.maxRating === null ? null : Number(body.maxRating),
      communityOnly: body.communityOnly === true,
    });
    return NextResponse.json({ success: true, ...preview });
  } catch (error) {
    logError("invite.preview", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(error, "Gagal memuat kandidat.") },
      { status: 400 }
    );
  }
}
