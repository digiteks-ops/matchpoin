import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { gowaStatus } from "@/lib/notifications/gowa-client";
import { getWhatsappProviderKind } from "@/lib/notifications/whatsapp-sender";
import { getOutboxStats } from "@/lib/notifications/whatsapp-outbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Status gateway + ringkasan antrean untuk halaman admin. */
export async function GET() {
  const auth = await requireApiRole("admin");
  if (auth instanceof NextResponse) return auth;

  try {
    const [status, stats] = await Promise.all([gowaStatus(), getOutboxStats()]);
    return NextResponse.json({
      success: true,
      provider: getWhatsappProviderKind(),
      gowa: status,
      outbox: stats,
    });
  } catch (error) {
    logError("admin.whatsapp.status", error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat status WhatsApp." },
      { status: 500 }
    );
  }
}
