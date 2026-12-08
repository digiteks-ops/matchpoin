import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import { respondToMatchInvitation } from "@/lib/services/match-invite-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Terima/tolak undangan. Hanya pemain yang diundang; idempoten. */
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
      { success: false, message: "Masuk untuk menanggapi undangan." },
      { status: 401 }
    );
  }

  let body: { action?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }
  if (body.action !== "accept" && body.action !== "decline") {
    return NextResponse.json(
      { success: false, message: "Tindakan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await respondToMatchInvitation({
      invitationId: params.id,
      userId: user.id,
      action: body.action,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("invitation.respond", error, {
      invitationId: params.id,
      userId: user.id,
      action: body.action,
    });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(error, "Gagal menanggapi undangan.") },
      { status: 400 }
    );
  }
}
