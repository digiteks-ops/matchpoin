import { NextResponse } from "next/server";
import { processOutbox } from "@/lib/notifications/whatsapp-outbox";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function isAuthorized(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return true;
  return request.headers.get("authorization") === `Bearer ${secret}`;
}

async function run(request: Request) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ success: false, message: "Tidak diizinkan." }, { status: 401 });
  }

  try {
    // Jaring pengaman: memproses sisa antrean bila UI pembuat sudah ditutup.
    const summary = await processOutbox();
    return NextResponse.json({ success: true, ...summary });
  } catch (err: unknown) {
    logError("cron.whatsapp_outbox", err);
    return NextResponse.json(
      { success: false, message: "Pemrosesan antrean WhatsApp gagal." },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  return run(request);
}

export async function POST(request: Request) {
  return run(request);
}
