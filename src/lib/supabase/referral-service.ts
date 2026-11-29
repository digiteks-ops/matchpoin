import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPlayerRatings } from "@/lib/players/player-rating-lookup";

export interface CommunityReferralSummary {
  code: string | null;
  count: number;
}

/**
 * Reads the host referral code and how many players registered through it.
 * Missing migration 00049 (or RLS denial) yields an inactive link instead of
 * breaking the host dashboard.
 */
export async function getCommunityReferralSummary(
  communityId: string
): Promise<CommunityReferralSummary> {
  let code: string | null = null;
  let count = 0;

  try {
    const supabase = createClient();
    const [{ data, error }, { count: referralCount }] = await Promise.all([
      supabase
        .from("communities")
        .select("referral_code")
        .eq("id", communityId)
        .maybeSingle(),
      supabase
        .from("community_referrals")
        .select("id", { count: "exact", head: true })
        .eq("community_id", communityId),
    ]);

    if (!error && data && typeof data.referral_code === "string") {
      code = data.referral_code;
    }
    count = referralCount ?? 0;
  } catch {
    return { code: null, count: 0 };
  }

  return { code, count };
}

export interface AdminReferralRegistration {
  id: string;
  referralCode: string;
  createdAt: string;
  playerId: string;
  playerName: string | null;
  playerRating: number | null;
  playerEmail: string;
  playerWhatsapp: string | null;
  hostId: string | null;
  hostName: string | null;
  hostRating: number | null;
  hostEmail: string | null;
  communityId: string;
  communityName: string;
}

function unique(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.filter((value): value is string => Boolean(value))));
}

/**
 * Lists every player who registered through a host referral link, including
 * the owning host and community. Uses the service role because Super Admin
 * must see rows across all communities.
 */
export async function listAdminReferralRegistrations(): Promise<
  AdminReferralRegistration[]
> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Supabase service role is not configured.");

  const { data, error } = await admin
    .from("community_referrals")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(1000);

  if (error) {
    throw new Error(`Gagal memuat data referral: ${error.message}`);
  }

  const rows = (data ?? []) as Array<{
    id: string;
    community_id: string;
    user_id: string;
    referral_code: string;
    referrer_id?: string | null;
    created_at: string;
  }>;
  if (rows.length === 0) return [];

  const communityIds = unique(rows.map((row) => row.community_id));

  const { data: communities, error: communityError } = await admin
    .from("communities")
    .select("id, name, admin_id")
    .in("id", communityIds);
  if (communityError) {
    throw new Error(`Gagal memuat komunitas referral: ${communityError.message}`);
  }

  const communityById = new Map(
    ((communities ?? []) as Array<{
      id: string;
      name: string;
      admin_id: string | null;
    }>).map((community) => [community.id, community])
  );

  const userIds = unique([
    ...rows.map((row) => row.user_id),
    ...rows.map((row) => row.referrer_id ?? null),
    ...(communities ?? []).map(
      (community: { admin_id: string | null }) => community.admin_id
    ),
  ]);

  const { data: users, error: userError } = userIds.length
    ? await admin
        .from("users")
        .select("id, full_name, email, phone")
        .in("id", userIds)
    : { data: [] as Array<{ id: string; full_name: string | null; email: string | null; phone: string | null }>, error: null };
  if (userError) {
    throw new Error(`Gagal memuat pemain referral: ${userError.message}`);
  }

  const userById = new Map(
    ((users ?? []) as Array<{
      id: string;
      full_name: string | null;
      email: string | null;
      phone: string | null;
    }>).map((user) => [user.id, user])
  );

  const ratings = await getPlayerRatings(userIds);

  return rows.map((row) => {
    const community = communityById.get(row.community_id);
    const hostId = row.referrer_id ?? community?.admin_id ?? null;
    const player = userById.get(row.user_id);
    const host = hostId ? userById.get(hostId) : null;

    return {
      id: row.id,
      referralCode: row.referral_code,
      createdAt: row.created_at,
      playerId: row.user_id,
      playerName: player?.full_name ?? null,
      playerRating: ratings.get(row.user_id) ?? null,
      playerEmail: player?.email ?? "",
      playerWhatsapp: player?.phone ?? null,
      hostId,
      hostName: host?.full_name ?? null,
      hostRating: hostId ? ratings.get(hostId) ?? null : null,
      hostEmail: host?.email ?? null,
      communityId: row.community_id,
      communityName: community?.name ?? "Komunitas",
    };
  });
}