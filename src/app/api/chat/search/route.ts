// src/app/api/chat/search/route.ts
//
// GET -> cari pemain atau host untuk memulai chat dari widget mengambang.
// Hasil dibatasi ke profil publik (view `public_players`), tanpa admin.
import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { searchChatTargets } from "@/lib/services/chat-search-service";
import { ERROR_GENERIC, logError, safeApiErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk mencari pemain." },
      { status: 401 }
    );
  }

  const params = new URL(request.url).searchParams;

  try {
    const results = await searchChatTargets({
      query: params.get("q") ?? "",
      excludeUserId: user.id,
      role: params.get("role"),
      limit: params.get("limit"),
    });
    return NextResponse.json({ success: true, results });
  } catch (err) {
    logError("chat.search.route", err, { userId: user.id });
    return NextResponse.json(
      { success: false, message: safeApiErrorMessage(err, ERROR_GENERIC) },
      { status: 400 }
    );
  }
}