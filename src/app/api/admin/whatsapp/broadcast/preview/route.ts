import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listBroadcastCommunities,
  resolveBroadcastRecipients,
  type BroadcastInput,
} from "@/lib/notifications/broadcast-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function parseInput(body: unknown): BroadcastInput {
  const source = (body ?? {}) as Record<string, unknown>;
  return {
    mode: typeof source.mode === "string" ? source.mode : null,
    message: typeof source.message === "string" ? source.message : null,
    communityIds: Array.isArray(source.communityIds) ? source.communityIds : [],
    ratingMin: source.ratingMin,
    ratingMax: source.ratingMax,
  };
}

/**
 * GET /api/admin/whatsapp/broadcast/preview
 *
 * Daftar komunitas untuk dropdown pemilihan penerima broadcast.
 */
export async function GET() {
  const auth = await requireApiRole("super_admin");
  if (auth instanceof NextResponse) return auth;

  try {
    const communities = await listBroadcastCommunities();
    return NextResponse.json({ success: true, communities });
  } catch (error) {
    logError("admin.whatsapp.broadcast.communities", error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar komunitas." },
      { status: 500 }
    );
  }
}

/**
 * POST /api/admin/whatsapp/broadcast/preview
 *
 * Hitung penerima sesuai mode (seluruh user / per komunitas) + rentang rating.
 * Tidak mengantrekan apa pun.
 */
export async function POST(request: Request) {
  const auth = await requireApiRole("super_admin");
  if (auth instanceof NextResponse) return auth;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await resolveBroadcastRecipients(parseInput(body));
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("admin.whatsapp.broadcast.preview", error);
    const message = error instanceof Error ? error.message : "Gagal menghitung penerima broadcast.";
    return NextResponse.json({ success: false, message }, { status: 400 });
  }
}
