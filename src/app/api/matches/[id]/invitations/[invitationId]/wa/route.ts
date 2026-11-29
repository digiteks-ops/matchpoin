import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import { buildInvitationWaUrl } from "@/lib/services/match-invite-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Fallback tanpa gateway: redirect ke wa.me dengan pesan undangan yang sudah
 * terisi. Nomor lengkap tidak ditulis di DOM halaman; hanya ada di server.
 */
export async function GET(
  _request: Request,
  { params }: { params: { id: string; invitationId: string } }
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    const login = new URL("/login", process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000");
    login.searchParams.set("redirectTo", `/matches/${params.id}`);
    return NextResponse.redirect(login);
  }

  try {
    const url = await buildInvitationWaUrl({
      matchId: params.id,
      creatorId: user.id,
      invitationId: params.invitationId,
    });
    return NextResponse.redirect(url);
  } catch (error) {
    logError("invite.wa_fallback", error, {
      matchId: params.id,
      userId: user.id,
      invitationId: params.invitationId,
    });
    return NextResponse.redirect(
      new URL(`/matches/${params.id}?waError=1`, process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000")
    );
  }
}
