import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { sendWhatsappMessage } from "@/lib/notifications/whatsapp-service";
import { normalizeWhatsappNumber } from "@/lib/notifications/whatsapp-core.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DEFAULT_TEST_MESSAGE =
  "Pesan tes dari MATCHPOIN. Jika Anda menerima pesan ini, gateway WhatsApp aktif.";

/** Kirim satu pesan tes. Nomor tidak pernah dikembalikan/di-log. */
export async function POST(request: Request) {
  const auth = await requireApiRole("admin");
  if (auth instanceof NextResponse) return auth;

  // Rate limit (audit Phase 1): pesan tes consuming gateway GOWA per panggilan.
  const limited = await enforceRateLimit(`admin-wa-test:${auth.session.user.id}`, 10, 60);
  if (limited) return limited;

  let body: { phone?: unknown; message?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const phone = normalizeWhatsappNumber(typeof body.phone === "string" ? body.phone : "");
  if (!phone) {
    return NextResponse.json(
      { success: false, message: "Nomor WhatsApp Indonesia tidak valid." },
      { status: 400 }
    );
  }
  const message =
    typeof body.message === "string" && body.message.trim()
      ? body.message.trim().slice(0, 1000)
      : DEFAULT_TEST_MESSAGE;

  try {
    const result = await sendWhatsappMessage(phone, message);
    if (!result.sent) {
      return NextResponse.json(
        {
          success: false,
          message:
            result.reason === "gateway-belum-dikonfigurasi" ||
            result.reason === "gowa-nonaktif"
              ? "Gateway WhatsApp belum aktif. Atur GOWA_ENABLED dan kredensialnya di server."
              : "Pesan tes gagal dikirim. Periksa status gateway.",
        },
        { status: 502 }
      );
    }
    return NextResponse.json({ success: true, message: "Pesan tes terkirim." });
  } catch (error) {
    logError("admin.whatsapp.test", error, { userId: auth.session.user.id });
    return NextResponse.json(
      { success: false, message: "Gagal mengirim pesan tes." },
      { status: 500 }
    );
  }
}
