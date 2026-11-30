import { NextResponse } from "next/server";
import { syncExpiredChallenges } from "@/lib/services/match-service";
import { isCronRequestAuthorized } from "@/lib/auth/cron";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function run(request: Request) {
  if (!isCronRequestAuthorized(request)) {
    return NextResponse.json({ success: false, message: "Tidak diizinkan." }, { status: 401 });
  }

  try {
    await syncExpiredChallenges(100, { force: true });
    return NextResponse.json({ success: true });
  } catch (err: unknown) {
    logError("cron.expire_challenges", err);
    return NextResponse.json(
      { success: false, message: "Pembersihan tantangan gagal." },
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
