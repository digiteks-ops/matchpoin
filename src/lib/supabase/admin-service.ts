import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPlayerRatings } from "@/lib/players/player-rating-lookup";
import { isSupabaseStorageConfigured } from "@/lib/storage/supabase";
import {
  adminMatchTotalPages,
  clampAdminMatchPage,
  clampAdminMatchPageSize,
  sanitizeAdminMatchSearch,
} from "@/lib/admin/admin-matches-core.mjs";

function admin() {
  const client = createAdminClient();
  if (!client) throw new Error("Supabase service role is not configured.");
  return client;
}

async function count(
  table: string,
  filter?: (query: { eq: (column: string, value: string) => unknown }) => unknown
) {
  // `select("*")` works for tables and views alike; `public_players` is a view
  // that exposes `user_id`, not `id`, so selecting "id" made the count fail.
  let query: unknown = admin().from(table).select("*", { count: "exact", head: true });
  if (filter) query = filter(query as { eq: (column: string, value: string) => unknown });
  const { count: total, error } = (await query) as {
    count: number | null;
    error: { message: string; code?: string; hint?: string } | null;
  };
  if (error) {
    const detail = [error.message, error.code, error.hint].filter(Boolean).join(" ");
    throw new Error(`Gagal menghitung ${table}: ${detail}`);
  }
  return total ?? 0;
}

export interface AdminDashboardStats {
  totalUsers: number;
  activePlayers: number;
  totalMatches: number;
  totalTournaments: number;
  pendingRegistrations: number;
  confirmedRegistrations: number;
}

export interface AdminActivityItem {
  id: string;
  matchId: string;
  matchTitle: string;
  matchTypeLabel: string;
  matchKindLabel: string;
  status: string;
  requestSummary: string;
  reason: string | null;
  createdAt: string;
  host: { id: string; name: string | null; email: string };
  player: { id: string; name: string | null; email: string };
}

export const ADMIN_ACTIVITY_PAGE_SIZE = 10;

function asMetaRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function getAdminDashboard(options: {
  activityPage?: number;
  activityPageSize?: number;
  activityQuery?: string;
} = {}): Promise<{
  stats: AdminDashboardStats;
  activity: AdminActivityItem[];
  activityPage: number;
  activityPageSize: number;
  activityTotal: number;
}> {
  const supabase = admin();
  const [totalUsers, activePlayers, totalMatches, totalTournaments, registrationStats] =
    await Promise.all([
      count("users"),
      count("public_players"),
      count("matches"),
      count("tournaments"),
      supabase.rpc("admin_registration_stats").then(({ data, error }) => {
        if (error) {
          // A missing/older stats RPC must not blank the whole dashboard.
          console.error("admin_registration_stats failed:", error.message);
          return { pending_entries: 0, accepted_entries: 0 };
        }
        return (data ?? {}) as {
          pending_entries?: number;
          accepted_entries?: number;
        };
      }),
    ]);

  const pendingRegistrations = Number(registrationStats.pending_entries ?? 0);
  const confirmedRegistrations = Number(registrationStats.accepted_entries ?? 0);

  const pageSize = Math.max(
    1,
    Math.trunc(options.activityPageSize ?? ADMIN_ACTIVITY_PAGE_SIZE)
  );
  const requestedPage = Math.max(1, Math.trunc(options.activityPage ?? 1));
  const searchQuery = (options.activityQuery ?? "").trim().toLowerCase();

  type ParticipantActivityRow = {
    id: string;
    match_id: string;
    user_id: string;
    team: number | null;
    metadata: unknown;
    joined_at: string;
    confirmed_at: string | null;
    matches:
      | {
          id: string;
          title: string | null;
          organizer_id: string;
          is_challenge: boolean | null;
          match_kind: string | null;
          metadata: unknown;
        }
      | Array<{
          id: string;
          title: string | null;
          organizer_id: string;
          is_challenge: boolean | null;
          match_kind: string | null;
          metadata: unknown;
        }>
      | null;
  };

  const { data: participantRows, error } = await supabase
    .from("match_participants")
    .select(
      "id, match_id, user_id, team, metadata, joined_at, confirmed_at, matches!inner(id, title, organizer_id, is_challenge, match_kind, metadata)"
    )
    .eq("is_organizer", false)
    .order("joined_at", { ascending: false })
    .limit(500);

  if (error) {
    // The activity feed is optional; log and show an empty list instead.
    console.error("admin activity log failed:", error.message);
  }

  const rows = error ? [] : ((participantRows ?? []) as unknown as ParticipantActivityRow[]);

  const userIds = new Set<string>();
  for (const row of rows) {
    if (row.user_id) userIds.add(row.user_id);
    const match = Array.isArray(row.matches) ? row.matches[0] : row.matches;
    if (match?.organizer_id) userIds.add(match.organizer_id);
  }

  const { data: usersData } = userIds.size
    ? await supabase
        .from("users")
        .select("id, full_name, email")
        .in("id", Array.from(userIds))
    : { data: [] as Array<{ id: string; full_name: string | null; email: string | null }> };

  const userById = new Map((usersData ?? []).map((user) => [user.id, user]));

  const allItems: AdminActivityItem[] = rows
    .map((row) => {
      const match = Array.isArray(row.matches) ? row.matches[0] : row.matches;
      if (!match) return null;

      const partMeta = asMetaRecord(row.metadata);
      const matchMeta = asMetaRecord(match.metadata);
      const status = String(partMeta.status ?? "confirmed");
      const role = typeof partMeta.role === "string" ? partMeta.role : "";
      const category = typeof matchMeta.category === "string" ? matchMeta.category : "";
      const kind =
        match.match_kind ??
        (typeof matchMeta.match_kind === "string" ? matchMeta.match_kind : "");

      const matchKindLabel =
        kind === "double" || category.includes("doubles")
          ? "Double"
          : kind === "coaching"
            ? "Coaching"
            : "Single";

      const matchTypeLabel = match.is_challenge
        ? "Ajak Sparring"
        : matchMeta.match_type === "private"
          ? "Privat"
          : "Open Match";

      const teamSuffix = row.team === 1 || row.team === 2 ? ` (Tim ${row.team})` : "";
      let requestSummary = `Bergabung${teamSuffix}`;
      if (status === "pending") {
        requestSummary = `Mengajukan bergabung${teamSuffix}`;
      } else if (status === "confirmed") {
        requestSummary =
          role === "host_partner"
            ? `Partner tetap host${teamSuffix}`
            : match.is_challenge
              ? `Menerima ajakan sparring${teamSuffix}`
              : `Disetujui bergabung${teamSuffix}`;
      } else if (status === "invited") {
        requestSummary = `Diundang sparring${teamSuffix}`;
      } else if (status === "rejected") {
        requestSummary = `Ditolak host${teamSuffix}`;
      } else if (status === "cancelled") {
        requestSummary = `Permohonan dibatalkan${teamSuffix}`;
      }

      const hostUser = userById.get(match.organizer_id);
      const playerUser = userById.get(row.user_id);

      return {
        id: row.id,
        matchId: match.id,
        matchTitle: match.title?.trim() || "Pertandingan",
        matchTypeLabel,
        matchKindLabel,
        status,
        requestSummary,
        reason: typeof partMeta.reason === "string" ? partMeta.reason : null,
        createdAt: row.confirmed_at || row.joined_at,
        host: {
          id: match.organizer_id,
          name: hostUser?.full_name ?? null,
          email: hostUser?.email ?? "",
        },
        player: {
          id: row.user_id,
          name: playerUser?.full_name ?? null,
          email: playerUser?.email ?? "",
        },
      };
    })
    .filter((item): item is AdminActivityItem => item !== null);

  const filteredItems = searchQuery
    ? allItems.filter((item) => {
        const haystack = [
          item.matchTitle,
          item.host.name ?? "",
          item.host.email,
          item.player.name ?? "",
          item.player.email,
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(searchQuery);
      })
    : allItems;

  const activityTotal = filteredItems.length;
  const activityTotalPages = Math.max(1, Math.ceil(activityTotal / pageSize));
  const activityPage = Math.min(requestedPage, activityTotalPages);
  const activityFrom = (activityPage - 1) * pageSize;
  const activity = filteredItems.slice(activityFrom, activityFrom + pageSize);

  return {
    stats: {
      totalUsers,
      activePlayers,
      totalMatches,
      totalTournaments,
      pendingRegistrations,
      confirmedRegistrations,
    },
    activity,
    activityPage,
    activityPageSize: pageSize,
    activityTotal,
  };
}

export interface AdminUserRow {
  id: string;
  email: string;
  full_name: string | null;
  created_at: string;
  roles: string;
  is_super_admin: number;
  is_admin: number;
}

export interface AdminPlayerRow {
  id: string;
  email: string;
  full_name: string | null;
  created_at: string;
  display_name: string | null;
  city_name: string | null;
  province: string | null;
  current_rating: number | string | null;
  matches_played: number | null;
  wins: number | null;
  losses: number | null;
  is_profile_public: boolean;
  profile_visibility: string;
  show_rating: boolean;
}

export interface AdminMatchRow {
  id: string;
  title: string;
  category: string;
  match_date: string;
  start_time: string;
  status: string;
  court_name: string | null;
  city_name: string | null;
  created_at: string;
  participant_count: number;
}

export interface AdminTournamentRow {
  id: string;
  name: string;
  category: string;
  season: string | null;
  status: string;
  max_participants: number;
  start_date: string;
  end_date: string;
  registration_deadline: string | null;
  confirmed_entries: number;
  pending_entries: number;
}

export interface AdminSystemHealth {
  database?: "healthy" | "degraded" | "error";
  authentication?: "healthy" | "degraded" | "error";
  storage?: "healthy" | "degraded" | "error";
  realtime?: "healthy" | "degraded" | "error";
}

export async function getAdminSettingsData(tab: string): Promise<{
  users: AdminUserRow[];
  players: AdminPlayerRow[];
  tournaments: AdminTournamentRow[];
  systemHealth: AdminSystemHealth;
  /** Jumlah seluruh pertandingan (bukan hanya yang tampil di satu halaman). */
  matchTotal: number;
}> {
  const supabase = admin();
  let users: AdminUserRow[] = [];
  let players: AdminPlayerRow[] = [];
  let tournaments: AdminTournamentRow[] = [];
  let matchTotal = 0;
  const systemHealth: AdminSystemHealth = {};
  const loadAll = tab === "all";

  if (loadAll || tab === "users" || tab === "overview") {
    const { data, error } = await supabase
      .from("users")
      .select("id, email, full_name, created_at")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(`Gagal memuat pengguna: ${error.message}`);

    const { data: roleRows, error: roleError } = await supabase
      .from("user_roles")
      .select("user_id, revoked_at, roles ( code )")
      .is("revoked_at", null);
    if (roleError) throw new Error(`Gagal memuat role: ${roleError.message}`);

    const rolesByUser = new Map<string, string[]>();
    for (const row of roleRows ?? []) {
      const role = (row as { roles?: { code?: string } | Array<{ code?: string }> }).roles;
      const code = Array.isArray(role) ? role[0]?.code : role?.code;
      if (!code) continue;
      const list = rolesByUser.get(row.user_id) ?? [];
      list.push(code);
      rolesByUser.set(row.user_id, list);
    }

    users = (data ?? []).map((user) => {
      const roles = rolesByUser.get(user.id) ?? ["player"];
      const sorted = Array.from(new Set(roles)).sort();
      return {
        id: user.id,
        email: user.email ?? "",
        full_name: user.full_name,
        created_at: user.created_at,
        roles: sorted.join(","),
        is_super_admin: sorted.includes("super_admin") ? 1 : 0,
        is_admin: sorted.includes("admin") ? 1 : 0,
      };
    });
  }

  if (loadAll || tab === "players" || tab === "overview") {
    const { data, error } = await supabase
      .from("public_players")
      .select(
        "user_id, full_name, display_name, city_name, province, current_rating, matches_played, wins, losses, profile_visibility, updated_at"
      )
      .order("updated_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(`Gagal memuat pemain: ${error.message}`);

    const playerIds = (data ?? []).map((row) => row.user_id);
    const { data: accounts } = playerIds.length
      ? await supabase.from("users").select("id, email, created_at").in("id", playerIds)
      : { data: [] as Array<{ id: string; email: string | null; created_at: string }> };
    const accountById = new Map((accounts ?? []).map((account) => [account.id, account]));

    players = (data ?? []).map((row) => ({
      id: row.user_id,
      email: accountById.get(row.user_id)?.email ?? "",
      full_name: row.full_name,
      created_at: accountById.get(row.user_id)?.created_at ?? row.updated_at,
      display_name: row.display_name,
      city_name: row.city_name,
      province: row.province,
      current_rating: row.current_rating,
      matches_played: row.matches_played,
      wins: row.wins,
      losses: row.losses,
      is_profile_public: true,
      profile_visibility: row.profile_visibility,
      show_rating: Boolean((row as Record<string, unknown>).show_rating),
    }));
  }

  if (loadAll || tab === "matches" || tab === "overview") {
    // Daftar pertandingan dipaginasi di /api/admin/matches (20 per halaman),
    // jadi di sini cukup jumlah totalnya untuk kartu statistik.
    matchTotal = await count("matches");
  }

  if (loadAll || tab === "tournaments" || tab === "overview") {
    const { data, error } = await supabase
      .from("tournaments")
      .select("id, name, category, season, status, max_participants, start_date, end_date, registration_deadline")
      .eq("is_league", true)
      .order("start_date", { ascending: false })
      .limit(200);
    if (error) throw new Error(`Gagal memuat turnamen: ${error.message}`);

    const tournamentIds = (data ?? []).map((row) => row.id);
    const { data: entries } = tournamentIds.length
      ? await supabase
          .from("tournament_participants")
          .select("tournament_id, entry_id, status")
          .in("tournament_id", tournamentIds)
      : { data: [] as Array<{ tournament_id: string; entry_id: string; status: string }> };

    const confirmedByTournament = new Map<string, Set<string>>();
    const pendingByTournament = new Map<string, Set<string>>();
    for (const entry of entries ?? []) {
      if (entry.status === "rejected") continue;
      const target = entry.status === "pending" ? pendingByTournament : confirmedByTournament;
      const set = target.get(entry.tournament_id) ?? new Set<string>();
      set.add(entry.entry_id);
      target.set(entry.tournament_id, set);
    }

    tournaments = (data ?? []).map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category ?? "",
      season: row.season,
      status: row.status,
      max_participants: row.max_participants,
      start_date: row.start_date,
      end_date: row.end_date,
      registration_deadline: row.registration_deadline,
      confirmed_entries: confirmedByTournament.get(row.id)?.size ?? 0,
      pending_entries: pendingByTournament.get(row.id)?.size ?? 0,
    }));
  }

  if (loadAll || tab === "overview") {
    try {
      const { error } = await supabase.from("roles").select("code", { head: true, count: "exact" });
      systemHealth.database = error ? "degraded" : "healthy";
    } catch {
      systemHealth.database = "error";
    }
    systemHealth.authentication =
      process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
        ? "healthy"
        : "degraded";
    systemHealth.storage = isSupabaseStorageConfigured() ? "healthy" : "degraded";
    systemHealth.realtime = "healthy";
  }

  return { users, players, tournaments, systemHealth, matchTotal };
}

// ---------------------------------------------------------------------------
// Manajemen pertandingan (/admin/settings?tab=matches)
// ---------------------------------------------------------------------------

/** Batas id hasil pencarian nama yang dipakai sebagai filter (jaga panjang URL). */
const ADMIN_MATCH_SEARCH_ID_LIMIT = 200;

export interface AdminMatchListRow extends AdminMatchRow {
  /** Nama host/penyelenggara pertandingan. */
  host_name: string | null;
  /** Nama peserta aktif (belum keluar) pada pertandingan. */
  participant_names: string[];
  /** true jika pembuat pertandingan memiliki role host/admin/super_admin. */
  created_by_host: boolean;
}

export interface AdminMatchListResult {
  matches: AdminMatchListRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  /** Kata kunci yang benar-benar dipakai (sudah dibersihkan). */
  query: string;
}

/** Nama tampilan pemain: display_name, lalu full_name, lalu email. */
async function resolveMatchPlayerNames(userIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (ids.length === 0) return names;

  const supabase = admin();
  const { data: players } = await supabase
    .from("public_players")
    .select("user_id, display_name, full_name")
    .in("user_id", ids);

  const missing: string[] = [];
  for (const id of ids) {
    const player = (players ?? []).find((row) => row.user_id === id);
    const name = player?.display_name || player?.full_name;
    if (name) names.set(id, name);
    else missing.push(id);
  }

  if (missing.length > 0) {
    const { data: accounts } = await supabase
      .from("users")
      .select("id, full_name, email")
      .in("id", missing);
    for (const account of accounts ?? []) {
      names.set(account.id, account.full_name || account.email || "Tanpa Nama");
    }
  }

  return names;
}

/**
 * ID pembuat pertandingan yang memiliki role host/admin/super_admin. Role
 * admin/super_admin dianggap host karena memiliki wewenang host (lihat
 * fungsi has_role di migration 00047).
 */
async function resolveHostCreatorIds(userIds: string[]): Promise<Set<string>> {
  const hosts = new Set<string>();
  const ids = Array.from(new Set(userIds.filter(Boolean)));
  if (ids.length === 0) return hosts;

  const hostRoleCodes = ["host", "admin", "super_admin"];
  const supabase = admin();
  const { data: roleRows } = await supabase
    .from("user_roles")
    .select("user_id, roles ( code )")
    .in("user_id", ids)
    .is("revoked_at", null);

  for (const row of roleRows ?? []) {
    const role = (row as { roles?: { code?: string } | Array<{ code?: string }> }).roles;
    const code = Array.isArray(role) ? role[0]?.code : role?.code;
    if (code && hostRoleCodes.includes(code)) hosts.add(row.user_id);
  }

  return hosts;
}

/**
 * Daftar pertandingan untuk admin: 20 per halaman, urut terbaru, dengan
 * pencarian global pada judul pertandingan, nama pemain peserta, dan nama host.
 */
export async function listAdminMatches(
  options: {
    query?: string | null;
    page?: number;
    pageSize?: number;
  } = {}
): Promise<AdminMatchListResult> {
  const supabase = admin();
  const query = sanitizeAdminMatchSearch(options.query);
  const pageSize = clampAdminMatchPageSize(options.pageSize);
  const requestedPage = clampAdminMatchPage(options.page);

  // Kata kunci dicocokkan ke nama pemain/host lebih dulu, lalu dipetakan ke
  // id pertandingan yang relevan.
  let matchedUserIds: string[] = [];
  let matchedMatchIds: string[] = [];
  if (query) {
    const like = `%${query}%`;
    const [byAccount, byPlayer] = await Promise.all([
      supabase
        .from("users")
        .select("id")
        .ilike("full_name", like)
        .limit(ADMIN_MATCH_SEARCH_ID_LIMIT),
      supabase
        .from("public_players")
        .select("user_id")
        .or(`display_name.ilike.${like},full_name.ilike.${like}`)
        .limit(ADMIN_MATCH_SEARCH_ID_LIMIT),
    ]);

    const ids = new Set<string>();
    for (const row of byAccount.data ?? []) ids.add(row.id);
    for (const row of byPlayer.data ?? []) if (row.user_id) ids.add(row.user_id);
    matchedUserIds = Array.from(ids).slice(0, ADMIN_MATCH_SEARCH_ID_LIMIT);

    if (matchedUserIds.length > 0) {
      const { data: participation } = await supabase
        .from("match_participants")
        .select("match_id")
        .in("user_id", matchedUserIds)
        .limit(2000);
      matchedMatchIds = Array.from(
        new Set((participation ?? []).map((row) => row.match_id))
      ).slice(0, ADMIN_MATCH_SEARCH_ID_LIMIT);
    }
  }

  const orFilter = (() => {
    if (!query) return null;
    const clauses = [`title.ilike.%${query}%`];
    if (matchedUserIds.length > 0) {
      clauses.push(`organizer_id.in.(${matchedUserIds.join(",")})`);
    }
    if (matchedMatchIds.length > 0) {
      clauses.push(`id.in.(${matchedMatchIds.join(",")})`);
    }
    return clauses.join(",");
  })();

  let countQuery = supabase.from("matches").select("id", { count: "exact", head: true });
  let dataQuery = supabase
    .from("matches")
    .select(
      "id, title, match_date, start_time, status, created_at, metadata, organizer_id, tennis_courts(name, address)"
    );
  if (orFilter) {
    countQuery = countQuery.or(orFilter);
    dataQuery = dataQuery.or(orFilter);
  }

  const { count: totalCount, error: countError } = await countQuery;
  if (countError) throw new Error(`Gagal menghitung pertandingan: ${countError.message}`);

  const total = totalCount ?? 0;
  const totalPages = adminMatchTotalPages(total, pageSize);
  const page = Math.min(requestedPage, totalPages);
  const from = (page - 1) * pageSize;

  const { data, error } = await dataQuery
    .order("created_at", { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw new Error(`Gagal memuat pertandingan: ${error.message}`);

  const rows = data ?? [];
  const matchIds = rows.map((row) => row.id);

  const { data: participantRows } = matchIds.length
    ? await supabase
        .from("match_participants")
        .select("match_id, user_id")
        .in("match_id", matchIds)
        .is("left_at", null)
    : { data: [] as Array<{ match_id: string; user_id: string }> };

  const participantsByMatch = new Map<string, string[]>();
  const countByMatch = new Map<string, number>();
  for (const participant of participantRows ?? []) {
    countByMatch.set(participant.match_id, (countByMatch.get(participant.match_id) ?? 0) + 1);
    const list = participantsByMatch.get(participant.match_id) ?? [];
    list.push(participant.user_id);
    participantsByMatch.set(participant.match_id, list);
  }

  const organizerIds = rows
    .map((row) => (row as { organizer_id?: string | null }).organizer_id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
  const participantIds = Array.from(participantsByMatch.values()).flat();
  const [nameById, hostCreatorIds] = await Promise.all([
    resolveMatchPlayerNames([...organizerIds, ...participantIds]),
    resolveHostCreatorIds(organizerIds),
  ]);

  const matches: AdminMatchListRow[] = rows.map((row) => {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const court = Array.isArray(row.tennis_courts) ? row.tennis_courts[0] : row.tennis_courts;
    const organizerId = (row as { organizer_id?: string | null }).organizer_id ?? null;
    const participantNames = (participantsByMatch.get(row.id) ?? [])
      .map((id) => nameById.get(id))
      .filter((name): name is string => Boolean(name));
    return {
      id: row.id,
      title: row.title,
      category: (typeof meta.category === "string" && meta.category) || "mens_singles",
      match_date: row.match_date,
      start_time: row.start_time,
      status: row.status,
      court_name:
        court?.name || (typeof meta.court_name === "string" ? meta.court_name : null),
      city_name: typeof meta.court_city === "string" ? meta.court_city : null,
      created_at: row.created_at,
      participant_count: countByMatch.get(row.id) ?? 0,
      host_name: organizerId ? nameById.get(organizerId) ?? null : null,
      participant_names: participantNames,
      created_by_host: organizerId ? hostCreatorIds.has(organizerId) : false,
    };
  });

  return { matches, total, page, pageSize, totalPages, query };
}

export interface PendingRegistration {
  id: string;
  tournamentId: string;
  tournamentName: string;
  tournamentCategory: string;
  tournamentMaxParticipants: number;
  userId: string;
  category: string;
  entryId: string;
  entryRole: string;
  partnerUserId: string | null;
  status: string;
  joinedAt: string;
  playerName: string;
  playerRating: number | null;
  partnerName: string | null;
  partnerRating: number | null;
  currentEntries: number;
}

export async function listPendingRegistrations(): Promise<PendingRegistration[]> {
  return listRegistrations();
}

export interface RegistrationFilters {
  tournamentId?: string;
  status?: string;
}

export async function listRegistrations(
  filters: RegistrationFilters = {}
): Promise<PendingRegistration[]> {
  const { data, error } = await admin().rpc("admin_list_registrations", {
    p_tournament_id: filters.tournamentId ?? null,
    p_status: filters.status ?? null,
  });
  if (error) throw new Error(`Gagal memuat pendaftaran: ${error.message}`);
  const rows = Array.isArray(data) ? (data as PendingRegistration[]) : [];
  if (rows.length === 0) return rows;

  const ratings = await getPlayerRatings(
    rows.flatMap((row) => [row.userId, row.partnerUserId])
  );

  return rows.map((row) => ({
    ...row,
    playerRating: ratings.get(row.userId) ?? null,
    partnerRating: row.partnerUserId
      ? ratings.get(row.partnerUserId) ?? null
      : null,
  }));
}

export interface RegistrationStats {
  pending: number;
  accepted: number;
  declined: number;
}

export async function getRegistrationStats(): Promise<RegistrationStats> {
  const { data, error } = await admin().rpc("admin_registration_stats");
  if (error) throw new Error(`Gagal memuat statistik pendaftaran: ${error.message}`);
  const row = (data ?? {}) as {
    pending_entries?: number;
    accepted_entries?: number;
    declined_entries?: number;
  };
  return {
    pending: Number(row.pending_entries ?? 0),
    accepted: Number(row.accepted_entries ?? 0),
    declined: Number(row.declined_entries ?? 0),
  };
}

export interface LeagueOption {
  id: string;
  name: string;
  category: string;
}

export async function listLeagueOptions(): Promise<LeagueOption[]> {
  const { data, error } = await admin()
    .from("tournaments")
    .select("id, name, category")
    .eq("is_league", true)
    .order("name", { ascending: true });
  if (error) throw new Error(`Gagal memuat daftar turnamen: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    category: row.category ?? "",
  }));
}

export interface RegistrationDecision {
  success: boolean;
  message: string;
  tournament_id?: string;
  tournament_name?: string;
  user_id?: string;
  partner_user_id?: string | null;
}

export async function approveRegistration(
  registrationId: string,
  actorId: string,
  reason: string | null
): Promise<RegistrationDecision> {
  const { data, error } = await admin().rpc("admin_approve_registration", {
    p_registration_id: registrationId,
    p_actor_id: actorId,
    p_reason: reason,
  });
  if (error) throw new Error(`Gagal menyetujui pendaftaran: ${error.message}`);
  return data as RegistrationDecision;
}

export async function rejectRegistration(
  registrationId: string,
  actorId: string,
  reason: string | null
): Promise<RegistrationDecision> {
  const { data, error } = await admin().rpc("admin_reject_registration", {
    p_registration_id: registrationId,
    p_actor_id: actorId,
    p_reason: reason,
  });
  if (error) throw new Error(`Gagal menolak pendaftaran: ${error.message}`);
  return data as RegistrationDecision;
}
