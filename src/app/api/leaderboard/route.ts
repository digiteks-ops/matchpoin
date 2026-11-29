import { NextResponse } from "next/server";
import { logError } from "@/lib/errors";
import { buildCommunityRankings } from "@/lib/community/community-ranking-core.mjs";
import { resolveCommunityLogoUrl } from "@/lib/community/logo";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { getActiveCities, queryPublicPlayerPage } from "@/lib/supabase/public-player-service";
import { signAvatarUrl } from "@/lib/storage/supabase";
import { PLAYERS_PAGE_SIZE, parsePageParam } from "@/lib/players/pagination";

export const dynamic = "force-dynamic";

interface CommunityRow {
  id: string;
  name: string;
  city: string | null;
  logo_key: string | null;
  logo_updated_at: string | null;
}

interface MemberRow {
  community_id: string;
  user_id: string;
}

async function loadCommunityRankings() {
  const supabase = createAdminClient() ?? createPublicClient();
  if (!supabase) return [];

  try {
    const [{ data: communities, error }, { data: members }] = await Promise.all([
      supabase
        .from("communities")
        .select("id, name, city, logo_key, logo_updated_at")
        .limit(200),
      supabase.from("community_members").select("community_id, user_id").eq("status", "approved").limit(5000),
    ]);
    if (error || !communities) return [];

    const rankedCommunities = (communities as CommunityRow[]).map((community) => ({
      ...community,
      logoUrl: resolveCommunityLogoUrl(community),
    }));

    const memberRows = (members ?? []) as MemberRow[];
    if (memberRows.length === 0) {
      return buildCommunityRankings(rankedCommunities, [], []);
    }

    const userIds = Array.from(new Set(memberRows.map((row) => row.user_id)));
    const players: { user_id: string; current_rating: number | null; wins: number | null }[] = [];
    for (let index = 0; index < userIds.length; index += 500) {
      const chunk = userIds.slice(index, index + 500);
      const { data } = await supabase
        .from("public_players")
        .select("user_id, current_rating, wins")
        .in("user_id", chunk);
      if (data) players.push(...data);
    }

    return buildCommunityRankings(rankedCommunities, memberRows, players);
  } catch (error) {
    logError("leaderboard.communities", error);
    return [];
  }
}

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const requestedLimit = Number(query.get("limit") ?? PLAYERS_PAGE_SIZE);
  if (!Number.isInteger(requestedLimit) || requestedLimit < 1 || requestedLimit > 500) {
    return NextResponse.json(
      { success: false, message: "Batas daftar pemain tidak valid." },
      { status: 400 }
    );
  }
  const page = parsePageParam(query.get("page"));

  try {
    const [result, cities, communities] = await Promise.all([
      queryPublicPlayerPage({
        page,
        pageSize: requestedLimit,
        // Peringkat: rating tertinggi, lalu kemenangan, lalu jumlah laga.
        order: "rating",
        search: query.get("search"),
        province: query.get("province"),
        cityId: query.get("city"),
        level: query.get("level"),
      }),
      getActiveCities(),
      loadCommunityRankings(),
    ]);

    const withSignedAvatars = await Promise.all(
      result.players.map(async (player) => ({
        ...player,
        avatarUrl: await signAvatarUrl(player.avatarUrl),
      }))
    );

    return NextResponse.json({
      success: true,
      players: withSignedAvatars,
      cities,
      communities,
      page: result.page,
      pageSize: result.pageSize,
      total: result.total,
      totalPages: result.totalPages,
    });
  } catch (error) {
    logError("leaderboard", error);
    return NextResponse.json(
      { success: false, message: "Gagal memuat leaderboard." },
      { status: 500 }
    );
  }
}