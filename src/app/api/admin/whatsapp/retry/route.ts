import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { retryOutboxRow } from "@/lib/notifications/whatsapp-outbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Kembalikan satu pesan gagal ke antrean. */
export async function POST(request: Request) {
  const auth = await requireApiRole("admin");
  if (auth instanceof NextResponse) return auth;

  let body: { id?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }
  const id = typeof body.id === "string" ? body.id : "";
  try {
    const ok = await retryOutboxRow(id);
    if (!ok) {
      return NextResponse.json(
        { success: false, message: "Pesan tidak ditemukan atau bukan berstatus gagal." },
        { status: 404 }
      );
    }
    return NextResponse.json({ success: true, message: "Pesan dimasukkan kembali ke antrean." });
  } catch (error) {
    logError("admin.whatsapp.retry", error);
    return NextResponse.json(
      { success: false, message: "Gagal mengulang pesan." },
      { status: 500 }
    );
  }
}
