import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  HostApplicationError,
  reviewHostApplication,
} from "@/lib/supabase/host-application-service";

export const dynamic = "force-dynamic";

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

  const payload = (body ?? {}) as {
    userId?: unknown;
    decision?: unknown;
    note?: unknown;
  };
  const userId = typeof payload.userId === "string" ? payload.userId.trim() : "";
  const decision = payload.decision;
  const note = typeof payload.note === "string" ? payload.note.trim() : null;

  if (!userId) {
    return NextResponse.json(
      { success: false, message: "Pengajuan host tidak ditemukan." },
      { status: 400 }
    );
  }
  if (decision !== "approved" && decision !== "rejected") {
    return NextResponse.json(
      { success: false, message: "Keputusan harus disetujui atau ditolak." },
      { status: 400 }
    );
  }

  try {
    await reviewHostApplication({
      userId,
      decision,
      actorId: auth.session.user.id,
      note,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("admin.hosts.review", error, { userId, decision });
    const message =
      error instanceof HostApplicationError
        ? error.message
        : "Keputusan pengajuan host gagal disimpan.";
    return NextResponse.json({ success: false, message }, { status: 400 });
  }
}
