import { NextResponse } from "next/server";
import { unstable_cache } from "next/cache";
import { logError } from "@/lib/errors";
import { buildCommunityRankings } from "@/lib/community/community-ranking-core.mjs";
import { resolveCommunityLogoUrl } from "@/lib/community/logo";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { getActiveCities, queryPublicPlayerPage } from "@/lib/supabase/public-player-service";
import { signAvatarUrls } from "@/lib/storage/supabase";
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

async function queryCommunityRankings() {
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
    // Potongan `.in()` tidak saling bergantung: kirim bersamaan, bukan berurutan.
    const chunks: string[][] = [];
    for (let index = 0; index < userIds.length; index += 500) {
      chunks.push(userIds.slice(index, index + 500));
    }
    const chunkResults = await Promise.all(
      chunks.map((chunk) =>
        supabase.from("public_players").select("user_id, current_rating, wins").in("user_id", chunk)
      )
    );
    const players: { user_id: string; current_rating: number | null; wins: number | null }[] = [];
    for (const { data } of chunkResults) {
      if (data) players.push(...data);
    }

    return buildCommunityRankings(rankedCommunities, memberRows, players);
  } catch (error) {
    logError("leaderboard.communities", error);
    return [];
  }
}

/**
 * Peringkat komunitas sama untuk semua pengunjung dan berubah lambat, jadi
 * hasilnya di-cache 60 detik. Tanpa cache, setiap muat leaderboard mengulang
 * rangkaian query komunitas + anggota + pemain.
 */
const loadCommunityRankings = unstable_cache(queryCommunityRankings, ["community-rankings"], {
  revalidate: 60,
  tags: ["community-rankings"],
});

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

    const signedAvatars = await signAvatarUrls(result.players.map((player) => player.avatarUrl));
    const withSignedAvatars = result.players.map((player, index) => ({
      ...player,
      avatarUrl: signedAvatars[index] ?? null,
    }));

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