import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/**
 * Minimal public health probe. Configuration details (env presence, provider
 * URLs, error messages) are intentionally not exposed; operators read the
 * server logs instead.
 */
export async function GET() {
  const timestamp = new Date().toISOString();
  let supabaseStatus: "connected" | "disconnected" = "disconnected";

  try {
    const supabase = createClient();
    const { error } = await supabase.auth.getSession();
    if (error) {
      console.error("health.supabase_error:", error.message);
    } else {
      supabaseStatus = "connected";
    }
  } catch (err) {
    console.error("health.supabase_error:", err instanceof Error ? err.message : err);
  }

  return NextResponse.json({
    status: "ok",
    timezone: process.env.NEXT_PUBLIC_DEFAULT_TIMEZONE || "Asia/Makassar",
    timestamp,
    services: {
      supabase: { status: supabaseStatus },
    },
  });
}