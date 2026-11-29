import { NextResponse } from "next/server";
import { autoConfirmDueMatches } from "@/lib/services/rating-service";
import { isCronRequestAuthorized } from "@/lib/auth/cron";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function run(request: Request) {
  if (!isCronRequestAuthorized(request)) {
    return NextResponse.json({ success: false, message: "Tidak diizinkan." }, { status: 401 });
  }

  try {
    const summary = await autoConfirmDueMatches(100);
    return NextResponse.json({ success: true, ...summary });
  } catch (err: unknown) {
    logError("cron.auto_confirm", err);
    return NextResponse.json(
      { success: false, message: "Konfirmasi otomatis gagal." },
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
