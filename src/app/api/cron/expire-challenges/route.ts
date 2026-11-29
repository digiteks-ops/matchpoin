import { NextResponse } from "next/server";
import { syncExpiredChallenges } from "@/lib/services/match-service";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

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
    await syncExpiredChallenges(100);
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
