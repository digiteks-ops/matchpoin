import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { resolveCommunityLogoUrl } from "@/lib/community/logo";
import { getPlatformAccountId } from "@/lib/community/platform-account";
import { isCommunityLogoObjectKey } from "@/lib/community/logo-core.mjs";
import { logError } from "@/lib/errors";
import {
  inspectCommunityLogoObject,
  removeCommunityLogoObject,
  InvalidSupabaseImageError,
} from "@/lib/storage/supabase";
import {
  notifyCommunityInvite,
  notifyCommunityInviteDecision,
  notifyCommunityJoinDecision,
  notifyCommunityJoinRequest,
} from "@/lib/notifications/notification-service";
import {
  notifyCommunityJoinDecisionViaWhatsapp,
  notifyCommunityJoinRequestViaWhatsapp,
} from "@/lib/notifications/whatsapp-service";
import { getPlayerRatings } from "@/lib/players/player-rating-lookup";
import {
  buildCommunityLeague,
  type CommunityLeague,
} from "@/lib/community/community-league-core.mjs";
import {
  normalizeWhatsappContact,
  whatsappContactUrl,
} from "@/lib/notifications/whatsapp-core.mjs";
import { requestNewCommunity } from "@/lib/supabase/community-host-service";

export interface CommunityRecord {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  city: string | null;
  admin_id: string | null;
  admin_phone: string | null;
  logo_key: string | null;
  logo_updated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommunityWithMeta extends CommunityRecord {
  admin_name: string | null;
  member_count: number;
  logo_url: string | null;
}

export interface CommunityMember {
  id: string;
  user_id: string;
  role: string;
  status: string;
  joined_at: string;
  /** Nama tampilan kanonis (player_profiles.display_name ?? users.full_name). */
  full_name: string | null;
  display_name: string | null;
  email: string | null;
  avatar_url: string | null;
  rating: number | null;
}

export interface CommunityJoinRequest {
  id: string;
  user_id: string;
  requested_at: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  rating: number | null;
}

export interface MyCommunity {
  id: string;
  name: string;
  city: string | null;
  status: CommunityMembershipStatus;
  role: string;
  logo_url: string | null;
  joined_at: string | null;
  requested_at: string | null;
  invited: boolean;
}

export interface CommunityMembershipDetail {
  status: CommunityMembershipStatus;
  invited: boolean;
  invitedBy: string | null;
}

export type AddCommunityMemberResult = "invited" | "approved";

export interface PublicCommunity {
  id: string;
  name: string;
  description: string | null;
  city: string | null;
  logo_url: string | null;
  member_count: number;
}

export type CommunityMembershipStatus =
  | "none"
  | "pending"
  | "approved"
  | "rejected";

export interface CommunityInput {
  name: string;
  description?: string | null;
  city?: string | null;
  adminPhone?: string | null;
}

export class CommunityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommunityError";
  }
}

const COMMUNITY_COLUMNS =
  "id, name, slug, description, city, admin_id, admin_phone, logo_key, logo_updated_at, created_at, updated_at";
// Terima UUID v1-v8: id pemain Supabase memakai v4, sedangkan data hasil migrasi
// bisa membawa versi lain. Pola versi 1-5 yang lama menolak id yang sah.
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function isCommunityId(value: string | null | undefined): value is string {
  return isUuid(value);
}

export function normalizeWhatsAppPhone(
  value: string | null | undefined
): string | null {
  return normalizeWhatsappContact(value) || null;
}

export function whatsappChatUrl(
  phone: string | null | undefined
): string | null {
  return whatsappContactUrl(phone) || null;
}

async function ownedCommunity(hostId: string, communityId: string) {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("communities")
    .select("id, name, admin_id")
    .eq("id", communityId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat komunitas.");
  if (!data) {
    throw new CommunityError("Komunitas tidak ditemukan atau bukan milik Anda.");
  }
  if (data.admin_id === hostId) return supabase;

  // Komunitas boleh dikelola semua host-nya (host utama maupun host tambahan).
  const { data: hostRow, error: hostError } = await supabase
    .from("community_hosts")
    .select("user_id")
    .eq("community_id", communityId)
    .eq("user_id", hostId)
    .maybeSingle();

  if (hostError) throw new CommunityError("Gagal memeriksa akses host.");
  if (!hostRow) {
    throw new CommunityError("Komunitas tidak ditemukan atau bukan milik Anda.");
  }
  return supabase;
}

interface MemberIdentity {
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
}

/**
 * Nama tampilan untuk sekumpulan anggota komunitas.
 *
 * View `public_players` adalah satu-satunya sumber data pemain yang boleh
 * dibaca pengunjung anonim dan sudah menggabungkan `player_profiles.display_name`
 * dengan `users.full_name`. Query langsung ke `users` mengembalikan nol baris
 * untuk anon di produksi, yang membuat semua nama jatuh ke "Pemain". Profil
 * privat (tidak ada di view) dilengkapi lewat service role bila tersedia.
 */
async function loadMemberIdentities(
  userIds: string[],
  options: { includeEmail?: boolean } = {}
): Promise<Map<string, MemberIdentity>> {
  const identities = new Map<string, MemberIdentity>();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return identities;

  const supabase = createClient();
  const { data: publicRows } = await supabase
    .from("public_players")
    .select("user_id, display_name, full_name, avatar_url")
    .in("user_id", unique);

  for (const row of (publicRows ?? []) as Array<{
    user_id: string;
    display_name: string | null;
    full_name: string | null;
    avatar_url: string | null;
  }>) {
    identities.set(row.user_id, {
      name: row.display_name || row.full_name || null,
      email: null,
      avatarUrl: row.avatar_url ?? null,
    });
  }

  const missing = unique.filter((id) => !identities.has(id));
  if (missing.length === 0 && !options.includeEmail) return identities;

  const client = createAdminClient() ?? supabase;
  const idsToLoad = missing.length > 0 ? missing : unique;
  const [{ data: users }, { data: profiles }] = await Promise.all([
    client
      .from("users")
      .select("id, full_name, avatar_url, email")
      .in("id", idsToLoad),
    client
      .from("player_profiles")
      .select("user_id, display_name")
      .in("user_id", idsToLoad),
  ]);

  const profileName = new Map(
    ((profiles ?? []) as { user_id: string; display_name: string | null }[]).map((row) => [
      row.user_id,
      row.display_name,
    ])
  );
  const userById = new Map(
    ((users ?? []) as Array<{
      id: string;
      full_name: string | null;
      avatar_url: string | null;
      email?: string | null;
    }>).map((row) => [row.id, row])
  );

  for (const id of idsToLoad) {
    const user = userById.get(id);
    const existing = identities.get(id);
    identities.set(id, {
      name:
        existing?.name ||
        profileName.get(id) ||
        user?.full_name ||
        null,
      email: user?.email ?? existing?.email ?? null,
      avatarUrl: existing?.avatarUrl ?? user?.avatar_url ?? null,
    });
  }

  return identities;
}

async function playerDisplayName(userId: string): Promise<string> {
  const admin = createAdminClient();
  if (!admin) return "Seorang pemain";

  const { data } = await admin
    .from("users")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();

  return data?.full_name || data?.email || "Seorang pemain";
}

async function hydratePendingMembers(
  rows: { id: string; user_id: string; requested_at: string }[]
): Promise<CommunityJoinRequest[]> {
  if (rows.length === 0) return [];

  const userIds = rows.map((row) => row.user_id);
  const [ratings, identities] = await Promise.all([
    getPlayerRatings(userIds),
    loadMemberIdentities(userIds, { includeEmail: true }),
  ]);

  return rows.map((row) => {
    const identity = identities.get(row.user_id);
    return {
      id: row.id,
      user_id: row.user_id,
      requested_at: row.requested_at,
      full_name: identity?.name ?? null,
      email: identity?.email ?? null,
      avatar_url: identity?.avatarUrl ?? null,
      rating: ratings.get(row.user_id) ?? null,
    };
  });
}

export async function listHostCommunities(
  hostId: string
): Promise<CommunityWithMeta[]> {
  const supabase = createClient();

  // Host dapat mengelola beberapa komunitas: yang ia pimpin (admin_id) dan
  // komunitas tempat ia menjadi host tambahan (community_hosts).
  const [managedResult, hostedResult] = await Promise.all([
    supabase
      .from("communities")
      .select(COMMUNITY_COLUMNS)
      .eq("admin_id", hostId),
    supabase.from("community_hosts").select("community_id").eq("user_id", hostId),
  ]);

  if (managedResult.error) throw new CommunityError("Gagal memuat komunitas.");

  const managed = (managedResult.data ?? []) as CommunityRecord[];
  const hostedIds = ((hostedResult.data ?? []) as { community_id: string }[])
    .map((row) => row.community_id)
    .filter((id) => !managed.some((community) => community.id === id));

  let hosted: CommunityRecord[] = [];
  if (hostedIds.length > 0) {
    const { data, error } = await supabase
      .from("communities")
      .select(COMMUNITY_COLUMNS)
      .in("id", hostedIds);
    if (error) throw new CommunityError("Gagal memuat komunitas.");
    hosted = (data ?? []) as CommunityRecord[];
  }

  const communities = [...managed, ...hosted].sort((a, b) =>
    a.created_at.localeCompare(b.created_at)
  );
  if (communities.length === 0) return [];

  const ids = communities.map((community) => community.id);
  const platformUserId = await getPlatformAccountId();
  const memberCountQuery = supabase
    .from("community_members")
    .select("community_id")
    .in("community_id", ids)
    .eq("status", "approved");
  const [{ data: memberRows }, { data: hostUser }] = await Promise.all([
    platformUserId ? memberCountQuery.neq("user_id", platformUserId) : memberCountQuery,
    supabase.from("users").select("full_name, email").eq("id", hostId).maybeSingle(),
  ]);

  const counts = new Map<string, number>();
  for (const row of (memberRows ?? []) as { community_id: string }[]) {
    counts.set(row.community_id, (counts.get(row.community_id) ?? 0) + 1);
  }

  const adminName = hostUser?.full_name || hostUser?.email || null;
  return communities.map((community) => ({
    ...community,
    admin_name: adminName,
    member_count: counts.get(community.id) ?? 0,
    logo_url: resolveCommunityLogoUrl(community),
  }));
}

export async function getHostCommunity(
  hostId: string
): Promise<CommunityWithMeta | null> {
  const communities = await listHostCommunities(hostId);
  return communities[0] ?? null;
}

export async function getCommunity(
  communityId: string
): Promise<CommunityWithMeta | null> {
  if (!isCommunityId(communityId)) return null;

  const supabase = createClient();
  const { data, error } = await supabase
    .from("communities")
    .select(COMMUNITY_COLUMNS)
    .eq("id", communityId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat komunitas.");
  if (!data) return null;

  const community = data as CommunityRecord;
  const platformUserId = await getPlatformAccountId();
  const memberCountQuery = supabase
    .from("community_members")
    .select("id", { count: "exact", head: true })
    .eq("community_id", community.id)
    .eq("status", "approved");
  const [identities, countResult] = await Promise.all([
    community.admin_id
      ? loadMemberIdentities([community.admin_id])
      : Promise.resolve(new Map<string, MemberIdentity>()),
    platformUserId ? memberCountQuery.neq("user_id", platformUserId) : memberCountQuery,
  ]);

  return {
    ...community,
    admin_name: community.admin_id
      ? identities.get(community.admin_id)?.name ?? null
      : null,
    member_count: countResult.count ?? 0,
    logo_url: resolveCommunityLogoUrl(community),
  };
}

export async function listCommunityMembers(
  communityId: string
): Promise<CommunityMember[]> {
  if (!isCommunityId(communityId)) return [];

  const supabase = createClient();
  const platformUserId = await getPlatformAccountId();
  const memberQuery = supabase
    .from("community_members")
    .select("id, user_id, role, status, joined_at")
    .eq("community_id", communityId)
    .eq("status", "approved")
    .order("joined_at", { ascending: true });
  const { data, error } = await (platformUserId
    ? memberQuery.neq("user_id", platformUserId)
    : memberQuery);

  if (error) throw new CommunityError("Gagal memuat anggota komunitas.");

  const rows = (data ?? []) as {
    id: string;
    user_id: string;
    role: string;
    status: string;
    joined_at: string;
  }[];
  if (rows.length === 0) return [];

  const userIds = rows.map((row) => row.user_id);
  const [ratings, identities] = await Promise.all([
    getPlayerRatings(userIds),
    loadMemberIdentities(userIds, { includeEmail: true }),
  ]);

  return rows.map((row) => {
    const identity = identities.get(row.user_id);
    return {
      ...row,
      full_name: identity?.name ?? null,
      display_name: identity?.name ?? null,
      email: identity?.email ?? null,
      avatar_url: identity?.avatarUrl ?? null,
      rating: ratings.get(row.user_id) ?? null,
    };
  });
}

/**
 * Liga Komunitas: setiap komunitas punya liganya sendiri. Peringkat disusun
 * dari pertandingan yang dicatat Host Komunitas (`matches.community_id`) dan
 * hasilnya sudah dikonfirmasi; `totalMatches` memakai hitungan yang sama.
 */
export async function getCommunityLeague(
  communityId: string,
  members?: CommunityMember[]
): Promise<CommunityLeague> {
  if (!isCommunityId(communityId)) return { totalMatches: 0, rows: [] };

  const supabase = createClient();
  const [memberRows, matchResult] = await Promise.all([
    members ? Promise.resolve(members) : listCommunityMembers(communityId),
    supabase
      .from("matches")
      .select(
        "id, match_results(team1_score, team2_score, winner_team, status), match_participants(user_id, team, left_at)"
      )
      .eq("community_id", communityId)
      .limit(5000),
  ]);

  if (matchResult.error) throw new CommunityError("Gagal memuat liga komunitas.");

  return buildCommunityLeague({
    members: memberRows,
    matches: (matchResult.data ?? []) as Array<Record<string, unknown>>,
  });
}

/**
 * Kode referral yang dipakai saat membagikan tautan pertandingan.
 *
 * Atribusi selalu mengarah ke komunitas laga atau komunitas penyelenggara,
 * bukan komunitas orang yang membagikan tautan. Dengan begitu tautan yang
 * dibagikan pemain lain tidak mengalihkan referral ke komunitasnya sendiri.
 */
export async function resolveMatchShareReferralCode(input: {
  communityId?: string | null;
  organizerId?: string | null;
}): Promise<string | null> {
  const supabase = createClient();

  if (input.communityId && isCommunityId(input.communityId)) {
    const { data } = await supabase
      .from("communities")
      .select("referral_code")
      .eq("id", input.communityId)
      .maybeSingle();
    if (typeof data?.referral_code === "string" && data.referral_code) {
      return data.referral_code;
    }
  }

  if (!input.organizerId) return null;

  const { data } = await supabase
    .from("communities")
    .select("referral_code")
    .eq("admin_id", input.organizerId)
    .order("created_at", { ascending: true })
    .limit(1);
  const code = Array.isArray(data) ? data[0]?.referral_code : null;
  return typeof code === "string" && code ? code : null;
}

/**
 * Komunitas baru kini wajib disetujui Super Admin (Phase 1). Fungsi ini
 * mencatat pendaftaran sebagai pengajuan; komunitas baru benar-benar dibuat
 * saat Super Admin menyetujui pengajuan tersebut.
 */
export async function createCommunity(
  hostId: string,
  input: CommunityInput
): Promise<{ pending: true }> {
  await requestNewCommunity({
    userId: hostId,
    communityName: input.name,
    city: input.city ?? null,
    description: input.description ?? null,
    adminPhone: input.adminPhone ?? null,
  });
  return { pending: true };
}

export async function updateCommunity(
  hostId: string,
  communityId: string,
  input: Partial<CommunityInput>
): Promise<CommunityRecord> {
  if (!isCommunityId(communityId)) {
    throw new CommunityError("Komunitas tidak ditemukan.");
  }

  const supabase = await ownedCommunity(hostId, communityId);
  const update: Record<string, string | null> = {};
  if (input.name !== undefined) update.name = input.name.trim();
  if (input.description !== undefined) {
    update.description = input.description?.trim() || null;
  }
  if (input.city !== undefined) update.city = input.city?.trim() || null;
  if (input.adminPhone !== undefined) {
    update.admin_phone = input.adminPhone?.trim() || null;
  }

  if (Object.keys(update).length === 0) {
    throw new CommunityError("Tidak ada perubahan untuk disimpan.");
  }

  const { data, error } = await supabase
    .from("communities")
    .update(update)
    .eq("id", communityId)
    .eq("admin_id", hostId)
    .select(COMMUNITY_COLUMNS)
    .single();

  if (error) throw new CommunityError("Gagal menyimpan pengaturan komunitas.");
  return data as CommunityRecord;
}

export async function addCommunityMember(
  hostId: string,
  communityId: string,
  playerId: string
): Promise<AddCommunityMemberResult> {
  if (!isCommunityId(communityId) || !isUuid(playerId)) {
    throw new CommunityError("Pemain atau komunitas tidak valid.");
  }

  const supabase = await ownedCommunity(hostId, communityId);

  // RLS `users` di database live menyembunyikan baris pemain lain dari host,
  // sehingga pengecekan dengan sesi host selalu mengembalikan null dan
  // pendaftaran gagal dengan "Pemain tidak ditemukan". Cek keberadaan pemain
  // memakai service role; bila tidak tersedia, biarkan foreign key yang
  // memvalidasi saat insert.
  const admin = createAdminClient();
  if (admin) {
    const { data: player, error: playerError } = await admin
      .from("users")
      .select("id")
      .eq("id", playerId)
      .maybeSingle();

    if (playerError) throw new CommunityError("Gagal memeriksa pemain.");
    if (!player) throw new CommunityError("Pemain tidak ditemukan.");
  }

  const { data: existing, error: existingError } = await supabase
    .from("community_members")
    .select("id, status, requested_at, invited_by")
    .eq("community_id", communityId)
    .eq("user_id", playerId)
    .maybeSingle();

  if (existingError) throw new CommunityError("Gagal memeriksa anggota komunitas.");

  const { data: community, error: communityError } = await supabase
    .from("communities")
    .select("name")
    .eq("id", communityId)
    .maybeSingle();

  if (communityError) throw new CommunityError("Gagal memuat komunitas.");
  const communityName = community?.name ?? "Komunitas";

  const now = new Date().toISOString();
  const notifyJoinApproved = async () => {
    try {
      await notifyCommunityJoinDecision(playerId, communityId, communityName, true);
    } catch (notifyError) {
      logError("community.member.add.notify.approved", notifyError, {
        playerId,
        communityId,
      });
    }

    try {
      const playerName = await playerDisplayName(playerId);
      await notifyCommunityJoinDecisionViaWhatsapp({
        playerId,
        playerName,
        communityId,
        communityName,
        approved: true,
      });
    } catch (notifyError) {
      logError("community.member.add.notify.approved.whatsapp", notifyError, {
        playerId,
        communityId,
      });
    }
  };

  if (existing) {
    if (existing.status === "approved") {
      throw new CommunityError("Pemain sudah menjadi anggota komunitas ini.");
    }

    // The player asked to join before this host action: their request already
    // carries consent, so adding them approves the existing request.
    if (existing.status === "pending" && !existing.invited_by) {
      const { error } = await supabase
        .from("community_members")
        .update({
          status: "approved",
          joined_at: now,
          requested_at: existing.requested_at ?? now,
          decided_at: now,
          decided_by: hostId,
        })
        .eq("id", existing.id)
        .eq("status", "pending");

      if (error) throw new CommunityError("Gagal menambahkan pemain ke komunitas.");
      await notifyJoinApproved();
      return "approved";
    }

    // A pending invitation is refreshed; a rejection from a previous request
    // becomes a fresh invitation. The player still has to confirm it.
    const { error } = await supabase
      .from("community_members")
      .update({
        status: "pending",
        invited_by: hostId,
        requested_at: now,
        decided_at: null,
        decided_by: null,
      })
      .eq("id", existing.id);

    if (error) throw new CommunityError("Gagal mengirim undangan komunitas.");

    try {
      const hostName = await playerDisplayName(hostId);
      await notifyCommunityInvite(
        playerId,
        communityId,
        communityName,
        hostName
      );
    } catch (notifyError) {
      logError("community.invite.notify.player", notifyError, {
        playerId,
        communityId,
      });
    }

    return "invited";
  }

  const { error } = await supabase.from("community_members").insert({
    community_id: communityId,
    user_id: playerId,
    role: "player",
    status: "pending",
    invited_by: hostId,
    requested_at: now,
  });

  if (error) {
    if (error.code === "23505") {
      throw new CommunityError("Pemain sudah diundang ke komunitas ini.");
    }
    if (error.code === "23503") {
      throw new CommunityError("Pemain tidak ditemukan.");
    }
    throw new CommunityError("Gagal mengirim undangan komunitas.");
  }

  try {
    const hostName = await playerDisplayName(hostId);
    await notifyCommunityInvite(playerId, communityId, communityName, hostName);
  } catch (notifyError) {
    logError("community.invite.notify.player", notifyError, {
      playerId,
      communityId,
    });
  }

  return "invited";
}

export async function removeCommunityMember(
  hostId: string,
  communityId: string,
  playerId: string
): Promise<void> {
  if (!isCommunityId(communityId) || !isUuid(playerId)) {
    throw new CommunityError("Pemain atau komunitas tidak valid.");
  }

  const supabase = await ownedCommunity(hostId, communityId);
  const { error } = await supabase
    .from("community_members")
    .delete()
    .eq("community_id", communityId)
    .eq("user_id", playerId);

  if (error) throw new CommunityError("Gagal mengeluarkan pemain dari komunitas.");
}

export async function getCommunityMembership(
  userId: string,
  communityId: string
): Promise<CommunityMembershipStatus> {
  const detail = await getCommunityMembershipDetail(userId, communityId);
  return detail.status;
}

export async function getCommunityMembershipDetail(
  userId: string,
  communityId: string
): Promise<CommunityMembershipDetail> {
  if (!isCommunityId(communityId) || !isUuid(userId)) {
    return { status: "none", invited: false, invitedBy: null };
  }

  const supabase = createClient();
  const { data, error } = await supabase
    .from("community_members")
    .select("status, invited_by")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat status keanggotaan.");

  const rawStatus = (data?.status ?? "none") as string;
  const status: CommunityMembershipStatus =
    rawStatus === "pending" || rawStatus === "approved" || rawStatus === "rejected"
      ? rawStatus
      : "none";
  const invitedBy = (data?.invited_by as string | null | undefined) ?? null;

  return {
    status,
    invited: status === "pending" && invitedBy !== null,
    invitedBy,
  };
}

export async function respondToCommunityInvite(
  userId: string,
  communityId: string,
  accept: boolean
): Promise<void> {
  if (!isCommunityId(communityId) || !isUuid(userId)) {
    throw new CommunityError("Undangan komunitas tidak valid.");
  }

  const supabase = createClient();
  const { data: community, error: communityError } = await supabase
    .from("communities")
    .select("id, name, admin_id")
    .eq("id", communityId)
    .maybeSingle();

  if (communityError) throw new CommunityError("Gagal memuat komunitas.");
  if (!community) throw new CommunityError("Komunitas tidak ditemukan.");

  const { data: existing, error } = await supabase
    .from("community_members")
    .select("id, status, invited_by")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat undangan komunitas.");
  if (!existing || existing.status !== "pending" || !existing.invited_by) {
    throw new CommunityError("Undangan tidak ditemukan atau sudah diproses.");
  }

  // Updating through the session client is not allowed for players, so the
  // invitation answer uses the service role after the checks above. The row is
  // addressed by id and never moves between communities.
  const writer = createAdminClient() ?? supabase;
  const now = new Date().toISOString();

  if (accept) {
    const { data: updated, error: updateError } = await writer
      .from("community_members")
      .update({
        status: "approved",
        joined_at: now,
        decided_at: now,
        decided_by: userId,
      })
      .eq("id", existing.id)
      .eq("user_id", userId)
      .eq("status", "pending")
      .eq("invited_by", existing.invited_by)
      .select("id")
      .maybeSingle();

    if (updateError) throw new CommunityError("Gagal menerima undangan komunitas.");
    if (!updated) throw new CommunityError("Undangan sudah diproses.");
  } else {
    const { error: deleteError } = await writer
      .from("community_members")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", userId)
      .eq("status", "pending")
      .eq("invited_by", existing.invited_by);

    if (deleteError) throw new CommunityError("Gagal menolak undangan komunitas.");
  }

  if (community.admin_id) {
    try {
      const playerName = await playerDisplayName(userId);
      await notifyCommunityInviteDecision(
        community.admin_id,
        community.id,
        community.name,
        playerName,
        accept
      );
    } catch (notifyError) {
      logError("community.invite.notify.host", notifyError, {
        userId,
        communityId,
      });
    }
  }
}

export async function requestJoinCommunity(
  userId: string,
  communityId: string
): Promise<void> {
  if (!isCommunityId(communityId) || !isUuid(userId)) {
    throw new CommunityError("Komunitas atau pemain tidak valid.");
  }

  const supabase = createClient();
  const { data: community, error } = await supabase
    .from("communities")
    .select("id, name, admin_id")
    .eq("id", communityId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat komunitas.");
  if (!community) throw new CommunityError("Komunitas tidak ditemukan.");
  if (community.admin_id === userId) {
    throw new CommunityError("Anda adalah host komunitas ini.");
  }

  const { data: existing, error: existingError } = await supabase
    .from("community_members")
    .select("id, status, invited_by")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existingError) throw new CommunityError("Gagal memuat status keanggotaan.");
  if (existing?.status === "approved") {
    throw new CommunityError("Anda sudah menjadi anggota komunitas ini.");
  }
  if (existing?.status === "pending") {
    throw new CommunityError(
      existing.invited_by
        ? "Anda memiliki undangan bergabung yang menunggu konfirmasi."
        : "Permintaan bergabung Anda masih menunggu persetujuan."
    );
  }

  if (existing) {
    const { error: deleteError } = await supabase
      .from("community_members")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", userId);

    if (deleteError) throw new CommunityError("Gagal mengirim ulang permintaan bergabung.");
  }

  const { error: insertError } = await supabase.from("community_members").insert({
    community_id: communityId,
    user_id: userId,
    role: "player",
    status: "pending",
    requested_at: new Date().toISOString(),
  });

  if (insertError) {
    if (insertError.code === "23505") {
      throw new CommunityError("Permintaan bergabung Anda sudah terkirim.");
    }
    throw new CommunityError("Gagal mengirim permintaan bergabung.");
  }

  if (community.admin_id) {
    try {
      const playerName = await playerDisplayName(userId);
      await notifyCommunityJoinRequest(
        community.admin_id,
        community.id,
        community.name,
        playerName
      );
      await notifyCommunityJoinRequestViaWhatsapp({
        hostId: community.admin_id,
        playerName,
        communityName: community.name,
      });
    } catch (notifyError) {
      logError("community.join.notify.host", notifyError, {
        userId,
        communityId,
      });
    }
  }
}

export async function cancelCommunityJoinRequest(
  userId: string,
  communityId: string
): Promise<void> {
  if (!isCommunityId(communityId) || !isUuid(userId)) {
    throw new CommunityError("Komunitas atau pemain tidak valid.");
  }

  const supabase = createClient();
  const { data: existing, error } = await supabase
    .from("community_members")
    .select("id, status, invited_by")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat permintaan bergabung.");
  if (!existing) throw new CommunityError("Permintaan bergabung tidak ditemukan.");
  if (existing.status !== "pending") {
    throw new CommunityError(
      "Hanya permintaan yang menunggu persetujuan yang dapat dibatalkan."
    );
  }
  if (existing.invited_by) {
    throw new CommunityError(
      "Gunakan tombol terima atau tolak untuk menjawab undangan komunitas."
    );
  }

  const { error: deleteError } = await supabase
    .from("community_members")
    .delete()
    .eq("id", existing.id)
    .eq("user_id", userId);

  if (deleteError) throw new CommunityError("Gagal membatalkan permintaan bergabung.");
}

export async function leaveCommunity(
  userId: string,
  communityId: string
): Promise<void> {
  if (!isCommunityId(communityId) || !isUuid(userId)) {
    throw new CommunityError("Komunitas atau pemain tidak valid.");
  }

  const supabase = createClient();
  const { data: community, error: communityError } = await supabase
    .from("communities")
    .select("id, admin_id")
    .eq("id", communityId)
    .maybeSingle();

  if (communityError) throw new CommunityError("Gagal memuat komunitas.");
  if (!community) throw new CommunityError("Komunitas tidak ditemukan.");
  if (community.admin_id === userId) {
    throw new CommunityError("Host tidak dapat keluar dari komunitas sendiri.");
  }

  const { data: existing, error } = await supabase
    .from("community_members")
    .select("id, status")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat status keanggotaan.");
  if (!existing || existing.status !== "approved") {
    throw new CommunityError("Anda bukan anggota komunitas ini.");
  }

  const { error: deleteError } = await supabase
    .from("community_members")
    .delete()
    .eq("id", existing.id)
    .eq("user_id", userId);

  if (deleteError) throw new CommunityError("Gagal keluar dari komunitas.");
}

export async function listPendingJoinRequests(
  hostId: string,
  communityId: string
): Promise<CommunityJoinRequest[]> {
  if (!isCommunityId(communityId)) return [];

  const supabase = await ownedCommunity(hostId, communityId);
  const { data, error } = await supabase
    .from("community_members")
    .select("id, user_id, requested_at")
    .eq("community_id", communityId)
    .eq("status", "pending")
    .is("invited_by", null)
    .order("requested_at", { ascending: true });

  if (error) throw new CommunityError("Gagal memuat permintaan bergabung.");

  const rows = (data ?? []) as {
    id: string;
    user_id: string;
    requested_at: string;
  }[];

  return hydratePendingMembers(rows);
}

export async function listPendingInvites(
  hostId: string,
  communityId: string
): Promise<CommunityJoinRequest[]> {
  if (!isCommunityId(communityId)) return [];

  const supabase = await ownedCommunity(hostId, communityId);
  const { data, error } = await supabase
    .from("community_members")
    .select("id, user_id, requested_at")
    .eq("community_id", communityId)
    .eq("status", "pending")
    .not("invited_by", "is", null)
    .order("requested_at", { ascending: true });

  if (error) throw new CommunityError("Gagal memuat undangan komunitas.");

  const rows = (data ?? []) as {
    id: string;
    user_id: string;
    requested_at: string;
  }[];

  return hydratePendingMembers(rows);
}

export async function countPendingJoinRequests(
  hostId: string,
  communityId: string
): Promise<number> {
  if (!isCommunityId(communityId)) return 0;

  const supabase = await ownedCommunity(hostId, communityId);
  const { count, error } = await supabase
    .from("community_members")
    .select("id", { count: "exact", head: true })
    .eq("community_id", communityId)
    .eq("status", "pending")
    .is("invited_by", null);

  if (error) throw new CommunityError("Gagal menghitung permintaan bergabung.");
  return count ?? 0;
}

export async function decideCommunityJoinRequest(
  hostId: string,
  communityId: string,
  memberId: string,
  approve: boolean
): Promise<void> {
  if (!isCommunityId(communityId) || !isUuid(memberId)) {
    throw new CommunityError("Permintaan bergabung tidak valid.");
  }

  const supabase = await ownedCommunity(hostId, communityId);
  const { data: community, error: communityError } = await supabase
    .from("communities")
    .select("name")
    .eq("id", communityId)
    .maybeSingle();

  if (communityError) throw new CommunityError("Gagal memuat komunitas.");

  const { data: existing, error } = await supabase
    .from("community_members")
    .select("id, user_id, status, joined_at, invited_by")
    .eq("id", memberId)
    .eq("community_id", communityId)
    .maybeSingle();

  if (error) throw new CommunityError("Gagal memuat permintaan bergabung.");
  if (!existing) throw new CommunityError("Permintaan bergabung tidak ditemukan.");
  if (existing.invited_by) {
    throw new CommunityError("Undangan komunitas harus dijawab oleh pemain.");
  }
  if (existing.status !== "pending") {
    throw new CommunityError("Permintaan bergabung sudah diproses.");
  }

  const now = new Date().toISOString();
  const { data: updated, error: updateError } = await supabase
    .from("community_members")
    .update({
      status: approve ? "approved" : "rejected",
      joined_at: approve ? now : existing.joined_at ?? now,
      decided_at: now,
      decided_by: hostId,
    })
    .eq("id", memberId)
    .eq("status", "pending")
    .is("invited_by", null)
    .select("id, user_id")
    .maybeSingle();

  if (updateError) throw new CommunityError("Gagal memproses permintaan bergabung.");
  if (!updated) throw new CommunityError("Permintaan bergabung sudah diproses.");

  try {
    await notifyCommunityJoinDecision(
      updated.user_id,
      communityId,
      community?.name ?? "Komunitas",
      approve
    );
  } catch (notifyError) {
    logError("community.join.notify.player", notifyError, {
      userId: updated.user_id,
      communityId,
      memberId,
    });
  }

  try {
    const playerName = await playerDisplayName(updated.user_id);
    await notifyCommunityJoinDecisionViaWhatsapp({
      playerId: updated.user_id,
      playerName,
      communityId,
      communityName: community?.name ?? "Komunitas",
      approved: approve,
    });
  } catch (notifyError) {
    logError("community.join.notify.player.whatsapp", notifyError, {
      userId: updated.user_id,
      communityId,
      memberId,
    });
  }
}

export async function listMyCommunities(userId: string): Promise<MyCommunity[]> {
  if (!isUuid(userId)) return [];

  const supabase = createClient();
  const { data, error } = await supabase
    .from("community_members")
    .select("id, community_id, status, role, joined_at, requested_at, invited_by")
    .eq("user_id", userId)
    .order("requested_at", { ascending: false });

  if (error) throw new CommunityError("Gagal memuat komunitas Anda.");

  const rows = (data ?? []) as {
    id: string;
    community_id: string;
    status: string;
    role: string;
    joined_at: string | null;
    requested_at: string | null;
    invited_by: string | null;
  }[];
  if (rows.length === 0) return [];

  const ids = Array.from(new Set(rows.map((row) => row.community_id)));
  const { data: communities, error: communityError } = await supabase
    .from("communities")
    .select("id, name, city, logo_key, logo_updated_at")
    .in("id", ids);

  if (communityError) throw new CommunityError("Gagal memuat komunitas Anda.");

  const byId = new Map(
    ((communities ?? []) as Array<{
      id: string;
      name: string;
      city: string | null;
      logo_key: string | null;
      logo_updated_at: string | null;
    }>).map((community) => [community.id, community])
  );

  return rows
    .map((row) => {
      const community = byId.get(row.community_id);
      if (!community) return null;

      const status = (row.status ?? "none") as CommunityMembershipStatus;
      return {
        id: community.id,
        name: community.name,
        city: community.city,
        status,
        role: row.role,
        logo_url: resolveCommunityLogoUrl(community),
        joined_at: row.joined_at,
        requested_at: row.requested_at,
        invited: status === "pending" && Boolean(row.invited_by),
      } satisfies MyCommunity;
    })
    .filter((entry): entry is MyCommunity => entry !== null);
}

export async function listPublicCommunities(
  limit = 100
): Promise<PublicCommunity[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("communities")
    .select("id, name, description, city, logo_key, logo_updated_at")
    .order("name", { ascending: true })
    .limit(limit);

  if (error) throw new CommunityError("Gagal memuat daftar komunitas.");

  const rows = (data ?? []) as Array<{
    id: string;
    name: string;
    description: string | null;
    city: string | null;
    logo_key: string | null;
    logo_updated_at: string | null;
  }>;
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const platformUserId = await getPlatformAccountId();
  const memberCountQuery = supabase
    .from("community_members")
    .select("community_id")
    .in("community_id", ids)
    .eq("status", "approved");
  const { data: memberRows } = await (platformUserId
    ? memberCountQuery.neq("user_id", platformUserId)
    : memberCountQuery);

  const counts = new Map<string, number>();
  for (const row of (memberRows ?? []) as { community_id: string }[]) {
    counts.set(row.community_id, (counts.get(row.community_id) ?? 0) + 1);
  }

  return rows
    .map((row) => ({
      id: row.id,
      name: row.name,
      description: row.description,
      city: row.city,
      logo_url: resolveCommunityLogoUrl(row),
      member_count: counts.get(row.id) ?? 0,
    }))
    .sort(
      (a, b) =>
        b.member_count - a.member_count || a.name.localeCompare(b.name)
    );
}

export async function setCommunityLogo(
  hostId: string,
  communityId: string,
  objectKey: string
): Promise<{ logoUrl: string | null }> {
  if (!isCommunityId(communityId)) {
    throw new CommunityError("Komunitas tidak ditemukan.");
  }
  if (!isCommunityLogoObjectKey(objectKey, communityId)) {
    throw new CommunityError("Kunci file logo tidak valid.");
  }

  const supabase = await ownedCommunity(hostId, communityId);
  const { data: current, error: currentError } = await supabase
    .from("communities")
    .select("logo_key")
    .eq("id", communityId)
    .maybeSingle();

  if (currentError) throw new CommunityError("Gagal memuat komunitas.");

  try {
    await inspectCommunityLogoObject(objectKey);
  } catch (error) {
    logError("community.logo.inspect", error, { communityId, objectKey });
    await removeCommunityLogoObject(objectKey);
    if (error instanceof InvalidSupabaseImageError) {
      throw new CommunityError(
        "Logo tidak valid. Gunakan JPG, PNG, atau WEBP maksimal 2 MB dan 512 x 512 piksel."
      );
    }
    throw new CommunityError("Layanan penyimpanan logo tidak tersedia.");
  }

  const logoUpdatedAt = new Date().toISOString();
  const { data, error } = await supabase
    .from("communities")
    .update({ logo_key: objectKey, logo_updated_at: logoUpdatedAt })
    .eq("id", communityId)
    .eq("admin_id", hostId)
    .select("logo_key, logo_updated_at")
    .single();

  if (error) throw new CommunityError("Gagal menyimpan logo komunitas.");

  const previousKey = (current as { logo_key?: string | null } | null)?.logo_key ?? null;
  if (previousKey && previousKey !== objectKey) {
    await removeCommunityLogoObject(previousKey);
  }

  return { logoUrl: resolveCommunityLogoUrl(data) };
}

export async function removeCommunityLogo(
  hostId: string,
  communityId: string
): Promise<void> {
  if (!isCommunityId(communityId)) {
    throw new CommunityError("Komunitas tidak ditemukan.");
  }

  const supabase = await ownedCommunity(hostId, communityId);
  const { data: current, error: currentError } = await supabase
    .from("communities")
    .select("logo_key")
    .eq("id", communityId)
    .maybeSingle();

  if (currentError) throw new CommunityError("Gagal memuat komunitas.");

  const { error } = await supabase
    .from("communities")
    .update({ logo_key: null, logo_updated_at: new Date().toISOString() })
    .eq("id", communityId)
    .eq("admin_id", hostId);

  if (error) throw new CommunityError("Gagal menghapus logo komunitas.");

  const previousKey = (current as { logo_key?: string | null } | null)?.logo_key ?? null;
  if (previousKey) await removeCommunityLogoObject(previousKey);
}
