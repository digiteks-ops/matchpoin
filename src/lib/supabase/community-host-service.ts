import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getPlatformAccountId } from "@/lib/community/platform-account";
import {
  notifyCommunityHostDecision,
  notifyCommunityHostRequest,
  notifySuperAdminsHostRequest,
} from "@/lib/notifications/notification-service";
import {
  getPlayerWhatsappNumber,
  isWhatsappConfigured,
  sendWhatsappMessage,
} from "@/lib/notifications/whatsapp-service";
import { getPlayerRatings } from "@/lib/players/player-rating-lookup";
import { logError } from "@/lib/errors";

/**
 * Pengajuan menjadi host (Phase 1).
 *
 * Pemain dapat mengajukan dua hal:
 *   a) menjadi host tambahan pada komunitas yang sudah ada — diputuskan oleh
 *      host utama komunitas tersebut;
 *   b) mendaftarkan komunitas baru — diputuskan oleh Super Admin.
 *
 * Keputusan disimpan lewat RPC `decide_community_host_request` (migrasi 00065)
 * supaya komunitas baru, baris community_hosts, keanggotaan, dan role host
 * tersimpan dalam satu transaksi.
 */

export type HostRequestKind = "join" | "new";
export type HostRequestStatus = "pending" | "approved" | "rejected";

export interface MyHostRequest {
  id: string;
  kind: HostRequestKind;
  status: HostRequestStatus;
  communityId: string | null;
  communityName: string;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface HostRequestRow extends MyHostRequest {
  applicantId: string;
  applicantName: string;
  applicantEmail: string | null;
  applicantWhatsapp: string | null;
  applicantRating: number | null;
  city: string | null;
  description: string | null;
  message: string | null;
  adminPhone: string | null;
}

export interface HostableCommunity {
  id: string;
  name: string;
  city: string | null;
  mainHostName: string | null;
}

export interface CommunityHostEntry {
  userId: string;
  name: string;
  email: string | null;
  whatsapp: string | null;
  isMain: boolean;
  since: string | null;
}

export interface AdminCommunityRow {
  id: string;
  name: string;
  city: string | null;
  createdAt: string;
  memberCount: number;
  hostCount: number;
  mainHostName: string | null;
}

export interface NewCommunityRequestInput {
  communityName: string;
  city?: string | null;
  description?: string | null;
  adminPhone?: string | null;
  message?: string | null;
}

export class HostRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HostRequestError";
  }
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const REQUEST_COLUMNS =
  "id, user_id, kind, community_id, community_name, community_city, community_description, admin_phone, message, status, note, created_at, decided_at";

function isUuid(value: string | null | undefined): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

function admin() {
  const client = createAdminClient();
  if (!client) throw new HostRequestError("Supabase service role tidak dikonfigurasi.");
  return client;
}

function toStatus(value: unknown): HostRequestStatus {
  return value === "approved" || value === "rejected" ? value : "pending";
}

function toKind(value: unknown): HostRequestKind {
  return value === "join" ? "join" : "new";
}

interface RequestRow {
  id: string;
  user_id: string;
  kind: string;
  community_id: string | null;
  community_name: string | null;
  community_city: string | null;
  community_description: string | null;
  admin_phone: string | null;
  message: string | null;
  status: string;
  note: string | null;
  created_at: string;
  decided_at: string | null;
}

async function hydrateRequests(rows: RequestRow[]): Promise<HostRequestRow[]> {
  if (rows.length === 0) return [];
  const client = admin();

  const communityIds = Array.from(
    new Set(rows.map((row) => row.community_id).filter((id): id is string => Boolean(id)))
  );
  const userIds = Array.from(new Set(rows.map((row) => row.user_id)));

  const [{ data: communities }, { data: users }, { data: profiles }, ratings] =
    await Promise.all([
      communityIds.length
        ? client.from("communities").select("id, name, city").in("id", communityIds)
        : Promise.resolve({
            data: [] as { id: string; name: string; city: string | null }[],
          }),
      client.from("users").select("id, full_name, email, phone").in("id", userIds),
      client.from("player_profiles").select("user_id, display_name").in("user_id", userIds),
      getPlayerRatings(userIds),
    ]);

  const communityById = new Map(
    ((communities ?? []) as { id: string; name: string; city: string | null }[]).map(
      (row) => [row.id, row]
    )
  );
  const userById = new Map(
    (
      (users ?? []) as {
        id: string;
        full_name: string | null;
        email: string | null;
        phone: string | null;
      }[]
    ).map((row) => [row.id, row])
  );
  const displayNameById = new Map(
    ((profiles ?? []) as { user_id: string; display_name: string | null }[]).map((row) => [
      row.user_id,
      row.display_name,
    ])
  );

  return rows.map((row) => {
    const community = row.community_id ? communityById.get(row.community_id) : null;
    const user = userById.get(row.user_id);
    return {
      id: row.id,
      kind: toKind(row.kind),
      status: toStatus(row.status),
      communityId: row.community_id,
      communityName: community?.name ?? row.community_name ?? "Komunitas",
      note: row.note,
      createdAt: row.created_at,
      decidedAt: row.decided_at,
      applicantId: row.user_id,
      applicantName: displayNameById.get(row.user_id) || user?.full_name || "Pemain",
      applicantEmail: user?.email ?? null,
      applicantWhatsapp: user?.phone ?? null,
      applicantRating: ratings.get(row.user_id) ?? null,
      city: row.community_city ?? community?.city ?? null,
      description: row.community_description,
      message: row.message,
      adminPhone: row.admin_phone,
    } satisfies HostRequestRow;
  });
}

async function displayNameOf(userId: string): Promise<string> {
  const client = createAdminClient();
  if (!client) return "Seorang pemain";
  const { data } = await client
    .from("users")
    .select("full_name, email")
    .eq("id", userId)
    .maybeSingle();
  return data?.full_name || data?.email || "Seorang pemain";
}

async function notifySafely(
  label: string,
  context: Record<string, unknown>,
  run: () => Promise<void>
): Promise<void> {
  try {
    await run();
  } catch (error) {
    logError(label, error, context);
  }
}

async function sendWhatsappSafely(userId: string, message: string): Promise<void> {
  if (!isWhatsappConfigured()) return;
  try {
    const number = await getPlayerWhatsappNumber(userId);
    if (!number) return;
    const result = await sendWhatsappMessage(number, message);
    if (!result.sent) {
      logError("host-request.whatsapp", new Error(result.reason ?? "gagal"), { userId });
    }
  } catch (error) {
    logError("host-request.whatsapp", error, { userId });
  }
}

/** Pengajuan host terakhir milik pemain (untuk halaman status). */
export async function getMyHostRequest(userId: string): Promise<MyHostRequest | null> {
  if (!isUuid(userId)) return null;
  const client = createAdminClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from("community_host_requests")
      .select(REQUEST_COLUMNS)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    if (!data) return null;

    const [row] = await hydrateRequests([data as RequestRow]);
    if (!row) return null;
    return {
      id: row.id,
      kind: row.kind,
      status: row.status,
      communityId: row.communityId,
      communityName: row.communityName,
      note: row.note,
      createdAt: row.createdAt,
      decidedAt: row.decidedAt,
    };
  } catch (error) {
    logError("host-request.mine", error, { userId });
    return null;
  }
}

/** Komunitas yang belum dipimpin/diikuti pemain sebagai host. */
export async function listHostableCommunities(
  userId: string
): Promise<HostableCommunity[]> {
  // Service role dipakai karena nama host utama diambil dari public.users yang
  // hanya terbaca oleh dirinya sendiri atau admin bila memakai sesi pemain.
  const supabase = admin();
  const [communityResult, hostResult, managedResult] = await Promise.all([
    supabase
      .from("communities")
      .select("id, name, city, admin_id")
      .order("name", { ascending: true })
      .limit(200),
    isUuid(userId)
      ? supabase.from("community_hosts").select("community_id").eq("user_id", userId)
      : Promise.resolve({ data: [] as { community_id: string }[], error: null }),
    isUuid(userId)
      ? supabase.from("communities").select("id").eq("admin_id", userId)
      : Promise.resolve({ data: [] as { id: string }[], error: null }),
  ]);

  if (communityResult.error) {
    throw new HostRequestError("Gagal memuat daftar komunitas.");
  }

  const excluded = new Set<string>();
  for (const row of (hostResult.data ?? []) as { community_id: string }[]) {
    excluded.add(row.community_id);
  }
  for (const row of (managedResult.data ?? []) as { id: string }[]) excluded.add(row.id);

  const communities = (communityResult.data ?? []) as {
    id: string;
    name: string;
    city: string | null;
    admin_id: string | null;
  }[];
  const mainHostIds = Array.from(
    new Set(
      communities
        .map((community) => community.admin_id)
        .filter((id): id is string => Boolean(id))
    )
  );

  const nameById = new Map<string, string | null>();
  if (mainHostIds.length > 0) {
    const { data: users } = await supabase
      .from("users")
      .select("id, full_name, email")
      .in("id", mainHostIds);
    for (const row of (users ?? []) as {
      id: string;
      full_name: string | null;
      email: string | null;
    }[]) {
      nameById.set(row.id, row.full_name || row.email || null);
    }
  }

  return communities
    .filter((community) => !excluded.has(community.id))
    .map((community) => ({
      id: community.id,
      name: community.name,
      city: community.city,
      mainHostName: community.admin_id ? nameById.get(community.admin_id) ?? null : null,
    }));
}

/** Ajukan diri sebagai host tambahan pada komunitas yang sudah ada. */
export async function requestJoinAsHost(input: {
  userId: string;
  communityId: string;
  message?: string | null;
}): Promise<void> {
  const { userId, communityId } = input;
  if (!isUuid(userId) || !isUuid(communityId)) {
    throw new HostRequestError("Komunitas tidak valid.");
  }

  const client = admin();
  const { data: community, error: communityError } = await client
    .from("communities")
    .select("id, name, admin_id")
    .eq("id", communityId)
    .maybeSingle();

  if (communityError) throw new HostRequestError("Gagal memuat komunitas.");
  if (!community) throw new HostRequestError("Komunitas tidak ditemukan.");

  const row = community as { id: string; name: string; admin_id: string | null };
  if (row.admin_id === userId) {
    throw new HostRequestError("Anda sudah menjadi host utama komunitas ini.");
  }

  const { data: existingHost } = await client
    .from("community_hosts")
    .select("user_id")
    .eq("community_id", communityId)
    .eq("user_id", userId)
    .maybeSingle();

  if (existingHost) throw new HostRequestError("Anda sudah menjadi host komunitas ini.");

  const { data: pending } = await client
    .from("community_host_requests")
    .select("id")
    .eq("user_id", userId)
    .eq("community_id", communityId)
    .eq("kind", "join")
    .eq("status", "pending")
    .maybeSingle();

  if (pending) {
    throw new HostRequestError("Pengajuan Anda masih menunggu keputusan host utama.");
  }

  const { error } = await client.from("community_host_requests").insert({
    user_id: userId,
    kind: "join",
    community_id: communityId,
    message: input.message?.trim() || null,
    status: "pending",
  });

  if (error) {
    if (error.code === "23505") {
      throw new HostRequestError("Pengajuan Anda masih menunggu keputusan host utama.");
    }
    throw new HostRequestError("Pengajuan host gagal dikirim.");
  }

  const applicantName = await displayNameOf(userId);
  if (row.admin_id) {
    await notifySafely(
      "host-request.join.notify",
      { userId, communityId },
      async () => {
        await notifyCommunityHostRequest(
          row.admin_id as string,
          communityId,
          row.name,
          applicantName
        );
      }
    );
    await sendWhatsappSafely(
      row.admin_id,
      `MATCHPOIN: ${applicantName} mengajukan diri sebagai host di komunitas "${row.name}". Buka dasbor host untuk menerima atau menolak pengajuan.`
    );
  }
}

/** Daftarkan komunitas baru; keputusan diambil Super Admin. */
export async function requestNewCommunity(
  input: NewCommunityRequestInput & { userId: string }
): Promise<void> {
  const { userId } = input;
  if (!isUuid(userId)) throw new HostRequestError("Sesi tidak valid.");

  const name = (input.communityName ?? "").trim();
  if (name.length < 2 || name.length > 80) {
    throw new HostRequestError("Nama komunitas wajib diisi (2-80 karakter).");
  }

  const client = admin();
  const { data: pending } = await client
    .from("community_host_requests")
    .select("id")
    .eq("user_id", userId)
    .eq("kind", "new")
    .eq("status", "pending")
    .maybeSingle();

  if (pending) {
    throw new HostRequestError(
      "Pendaftaran komunitas Anda masih menunggu persetujuan Super Admin."
    );
  }

  const { data: inserted, error } = await client
    .from("community_host_requests")
    .insert({
      user_id: userId,
      kind: "new",
      community_name: name,
      community_city: input.city?.trim() || null,
      community_description: input.description?.trim() || null,
      admin_phone: input.adminPhone?.trim() || null,
      message: input.message?.trim() || null,
      status: "pending",
    })
    .select("id")
    .single();

  if (error) {
    if (error.code === "23505") {
      throw new HostRequestError(
        "Pendaftaran komunitas Anda masih menunggu persetujuan Super Admin."
      );
    }
    throw new HostRequestError("Pendaftaran komunitas gagal dikirim.");
  }

  const applicantName = await displayNameOf(userId);
  await notifySafely("host-request.new.notify", { userId }, async () => {
    await notifySuperAdminsHostRequest({
      requestId: (inserted as { id: string }).id,
      communityName: name,
      applicantName,
    });
  });
}

/** Pemain membatalkan pengajuannya sendiri selama masih menunggu keputusan. */
export async function cancelMyHostRequest(userId: string, requestId: string): Promise<void> {
  if (!isUuid(userId) || !isUuid(requestId)) {
    throw new HostRequestError("Pengajuan host tidak ditemukan.");
  }

  const client = admin();
  const { data, error } = await client
    .from("community_host_requests")
    .delete()
    .eq("id", requestId)
    .eq("user_id", userId)
    .eq("status", "pending")
    .select("id");

  if (error) throw new HostRequestError("Pengajuan gagal dibatalkan.");
  if (!data || data.length === 0) {
    throw new HostRequestError(
      "Pengajuan sudah diproses atau tidak ditemukan sehingga tidak bisa dibatalkan."
    );
  }
}

/** Pengajuan host (jalur a) yang menunggu keputusan host utama. */
export async function listPendingHostJoinRequests(
  mainHostId: string
): Promise<HostRequestRow[]> {
  if (!isUuid(mainHostId)) return [];
  const client = admin();

  const { data: communities, error } = await client
    .from("communities")
    .select("id")
    .eq("admin_id", mainHostId);
  if (error) throw new HostRequestError("Gagal memuat komunitas Anda.");

  const communityIds = ((communities ?? []) as { id: string }[]).map((row) => row.id);
  if (communityIds.length === 0) return [];

  const { data, error: requestError } = await client
    .from("community_host_requests")
    .select(REQUEST_COLUMNS)
    .eq("kind", "join")
    .eq("status", "pending")
    .in("community_id", communityIds)
    .order("created_at", { ascending: true });
  if (requestError) throw new HostRequestError("Gagal memuat pengajuan host.");

  return hydrateRequests((data ?? []) as RequestRow[]);
}

/** Pendaftaran komunitas baru yang menunggu keputusan Super Admin. */
export async function listPendingCommunityApplications(): Promise<HostRequestRow[]> {
  const { data, error } = await admin()
    .from("community_host_requests")
    .select(REQUEST_COLUMNS)
    .eq("kind", "new")
    .eq("status", "pending")
    .order("created_at", { ascending: true });
  if (error) throw new HostRequestError("Gagal memuat pendaftaran komunitas.");
  return hydrateRequests((data ?? []) as RequestRow[]);
}

/** Riwayat keputusan pendaftaran komunitas baru. */
export async function listReviewedCommunityApplications(
  limit = 20
): Promise<HostRequestRow[]> {
  const { data, error } = await admin()
    .from("community_host_requests")
    .select(REQUEST_COLUMNS)
    .eq("kind", "new")
    .in("status", ["approved", "rejected"])
    .order("decided_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw new HostRequestError("Gagal memuat riwayat pendaftaran komunitas.");
  return hydrateRequests((data ?? []) as RequestRow[]);
}

/**
 * Putuskan pengajuan host. Jalur `join` hanya boleh diputuskan host utama
 * komunitas, jalur `new` hanya Super Admin — aturan yang sama juga ditegakkan
 * di dalam RPC.
 */
export async function decideHostRequest(input: {
  requestId: string;
  actorId: string;
  approve: boolean;
  note?: string | null;
}): Promise<void> {
  const { requestId, actorId } = input;
  if (!isUuid(requestId) || !isUuid(actorId)) {
    throw new HostRequestError("Pengajuan host tidak valid.");
  }

  const client = admin();
  const { data: request, error: requestError } = await client
    .from("community_host_requests")
    .select(REQUEST_COLUMNS)
    .eq("id", requestId)
    .maybeSingle();
  if (requestError) throw new HostRequestError("Gagal memuat pengajuan host.");
  if (!request) throw new HostRequestError("Pengajuan host tidak ditemukan.");

  const row = request as RequestRow;
  if (row.status !== "pending") {
    throw new HostRequestError("Pengajuan host sudah diproses.");
  }

  const note = input.note?.trim() || null;
  const { data: communityId, error } = await client.rpc(
    "decide_community_host_request",
    {
      p_request_id: requestId,
      p_actor_id: actorId,
      p_approve: input.approve,
      p_note: note,
    }
  );

  if (error) {
    // RPC ini melempar pesan Indonesia yang sudah ditulis untuk admin
    // (migrasi 00065: "Hanya host utama komunitas yang dapat memutuskan
    // pengajuan ini." dsb). Pre-fix code membuang prefix "NNNNN: " agar pesan
    // RPC tampil utuh; jangan pakai safeApiErrorMessage di sini karena pesan
    // ramah tidak mengandung pola DB — cukup ambil apa adanya.
    const message = error.message?.replace(/^[0-9A-Z]{4,10}:\s*/i, "") ?? "";
    throw new HostRequestError(message || "Keputusan pengajuan host gagal disimpan.");
  }

  const kind = toKind(row.kind);
  const [hydrated] = await hydrateRequests([row]);
  const communityName = hydrated?.communityName ?? row.community_name ?? "Komunitas";
  const targetCommunityId = (communityId as string | null) ?? row.community_id;

  await notifySafely(
    "host-request.decision.notify",
    { requestId, userId: row.user_id },
    async () => {
      await notifyCommunityHostDecision({
        userId: row.user_id,
        approved: input.approve,
        kind,
        communityName,
        communityId: targetCommunityId,
        note,
      });
    }
  );

  await sendWhatsappSafely(
    row.user_id,
    input.approve
      ? kind === "new"
        ? `MATCHPOIN: Komunitas "${communityName}" telah disetujui. Anda kini host utama komunitas tersebut.`
        : `MATCHPOIN: Anda kini menjadi host di "${communityName}".`
      : `MATCHPOIN: Pengajuan Anda untuk "${communityName}" ditolak.${note ? ` Catatan: ${note}` : ""}`
  );
}

/** Host komunitas (utama dan tambahan). */
export async function listCommunityHosts(
  communityId: string
): Promise<CommunityHostEntry[]> {
  if (!isUuid(communityId)) return [];
  const supabase = createClient();

  const [{ data: hosts }, { data: community }] = await Promise.all([
    supabase
      .from("community_hosts")
      .select("user_id, is_main, created_at")
      .eq("community_id", communityId),
    supabase.from("communities").select("admin_id").eq("id", communityId).maybeSingle(),
  ]);

  const rows = (hosts ?? []) as {
    user_id: string;
    is_main: boolean;
    created_at: string;
  }[];
  const mainHostId = (community as { admin_id?: string | null } | null)?.admin_id ?? null;
  const userIds = Array.from(
    new Set([...rows.map((row) => row.user_id), ...(mainHostId ? [mainHostId] : [])])
  );
  if (userIds.length === 0) return [];

  const { data: users } = await supabase
    .from("users")
    .select("id, full_name, email, phone")
    .in("id", userIds);
  const userById = new Map(
    (
      (users ?? []) as {
        id: string;
        full_name: string | null;
        email: string | null;
        phone: string | null;
      }[]
    ).map((row) => [row.id, row])
  );

  const entries = new Map<string, CommunityHostEntry>();
  for (const row of rows) {
    const user = userById.get(row.user_id);
    entries.set(row.user_id, {
      userId: row.user_id,
      name: user?.full_name || user?.email || "Host",
      email: user?.email ?? null,
      whatsapp: user?.phone ?? null,
      isMain: row.is_main || row.user_id === mainHostId,
      since: row.created_at,
    });
  }

  // Host utama selalu tampil meski baris community_hosts belum ada.
  if (mainHostId && !entries.has(mainHostId)) {
    const user = userById.get(mainHostId);
    entries.set(mainHostId, {
      userId: mainHostId,
      name: user?.full_name || user?.email || "Host",
      email: user?.email ?? null,
      whatsapp: user?.phone ?? null,
      isMain: true,
      since: null,
    });
  } else if (mainHostId) {
    const existing = entries.get(mainHostId);
    if (existing) entries.set(mainHostId, { ...existing, isMain: true });
  }

  return Array.from(entries.values()).sort(
    (a, b) => Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name)
  );
}

/** Daftar komunitas untuk halaman Super Admin (termasuk yang belum punya host). */
export async function listCommunitiesForAdmin(): Promise<AdminCommunityRow[]> {
  const client = admin();
  const { data: communities, error } = await client
    .from("communities")
    .select("id, name, city, admin_id, created_at")
    .order("created_at", { ascending: true });
  if (error) throw new HostRequestError("Gagal memuat daftar komunitas.");

  const rows = (communities ?? []) as {
    id: string;
    name: string;
    city: string | null;
    admin_id: string | null;
    created_at: string;
  }[];
  if (rows.length === 0) return [];

  const ids = rows.map((row) => row.id);
  const platformUserId = await getPlatformAccountId();
  const memberCountQuery = client
    .from("community_members")
    .select("community_id")
    .in("community_id", ids)
    .eq("status", "approved");
  const [membersResult, hostsResult] = await Promise.all([
    platformUserId ? memberCountQuery.neq("user_id", platformUserId) : memberCountQuery,
    client.from("community_hosts").select("community_id").in("community_id", ids),
  ]);

  const memberCounts = new Map<string, number>();
  for (const row of (membersResult.data ?? []) as { community_id: string }[]) {
    memberCounts.set(row.community_id, (memberCounts.get(row.community_id) ?? 0) + 1);
  }
  const hostCounts = new Map<string, number>();
  for (const row of (hostsResult.data ?? []) as { community_id: string }[]) {
    hostCounts.set(row.community_id, (hostCounts.get(row.community_id) ?? 0) + 1);
  }

  const mainHostIds = Array.from(
    new Set(rows.map((row) => row.admin_id).filter((id): id is string => Boolean(id)))
  );
  const nameById = new Map<string, string>();
  if (mainHostIds.length > 0) {
    const { data: users } = await client
      .from("users")
      .select("id, full_name, email")
      .in("id", mainHostIds);
    for (const row of (users ?? []) as {
      id: string;
      full_name: string | null;
      email: string | null;
    }[]) {
      nameById.set(row.id, row.full_name || row.email || "Host");
    }
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    city: row.city,
    createdAt: row.created_at,
    memberCount: memberCounts.get(row.id) ?? 0,
    hostCount: Math.max(hostCounts.get(row.id) ?? 0, row.admin_id ? 1 : 0),
    mainHostName: row.admin_id ? nameById.get(row.admin_id) ?? null : null,
  }));
}

/** Super Admin menghapus komunitas pendaftaran yang tidak layak. */
export async function deleteCommunityAsAdmin(
  actorId: string,
  communityId: string
): Promise<void> {
  if (!isUuid(actorId) || !isUuid(communityId)) {
    throw new HostRequestError("Komunitas tidak valid.");
  }

  const client = admin();
  const { data, error } = await client
    .from("communities")
    .delete()
    .eq("id", communityId)
    .select("id, name");
  if (error) throw new HostRequestError("Komunitas gagal dihapus.");
  if (!data || data.length === 0) throw new HostRequestError("Komunitas tidak ditemukan.");

  const deleted = data[0] as { id: string; name: string };
  await notifySafely("community.admin.delete.audit", { communityId }, async () => {
    await client.from("audit_logs").insert({
      actor_id: actorId,
      action: "community_deleted",
      entity_type: "communities",
      entity_id: communityId,
      metadata: { name: deleted.name },
    });
  });
}
