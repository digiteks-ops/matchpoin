import { NextResponse } from "next/server";
import { logError } from "@/lib/errors";
import {
  getActiveCities,
  normalizePublicPlayerOrder,
  queryPublicPlayerPage,
} from "@/lib/supabase/public-player-service";
import { signAvatarUrls } from "@/lib/storage/supabase";
import { PLAYERS_PAGE_SIZE, parsePageParam } from "@/lib/players/pagination";

export const dynamic = "force-dynamic";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f-]{27}$/i;

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const requestedLimit = Number(query.get("limit") ?? PLAYERS_PAGE_SIZE);
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 500) {
    return NextResponse.json(
      { success: false, message: "Batas daftar pemain tidak valid." },
      { status: 400 }
    );
  }
  // `last_active` = urutkan dari yang paling baru login.
  const order = normalizePublicPlayerOrder(query.get("order"));
  const page = parsePageParam(query.get("page"));
  const exclude = query.get("exclude");

  try {
    const [result, cities] = await Promise.all([
      queryPublicPlayerPage({
        page,
        pageSize: requestedLimit,
        order,
        search: query.get("search"),
        province: query.get("province"),
        cityId: query.get("city"),
        level: query.get("level"),
        excludeUserId: exclude && UUID_PATTERN.test(exclude) ? exclude : null,
      }),
      getActiveCities(),
    ]);

    const signedAvatars = await signAvatarUrls(result.players.map((player) => player.avatarUrl));
    const players = result.players.map((player, index) => ({
      ...player,
      avatarUrl: signedAvatars[index] ?? null,
    }));

    return NextResponse.json({
      success: true,
      players,
      cities,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    });
  } catch (error) {
    logError("players.list", error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar pemain." },
      { status: 500 }
    );
  }
}