import "server-only";
import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { createPublicClient } from "@/lib/supabase/public";
import { RATING_TIERS } from "@/lib/rating/rating-tier-core.mjs";
import {
  PLAYERS_MAX_PAGE_SIZE,
  PLAYERS_PAGE_SIZE,
  clampPage,
  pageOffset,
  totalPagesFor,
} from "@/lib/players/pagination";

export interface PublicPlayer {
  userId: string;
  email: null;
  fullName: string;
  displayName: string;
  avatarUrl: string | null;
  gender: string | null;
  cityId: string | null;
  cityName: string;
  province: string | null;
  bio: string | null;
  preferredHand: "right" | "left";
  backhand: "one_handed" | "two_handed";
  playFrequency: string | null;
  selfAssessedLevel: string | null;
  playingSince: string | null;
  preferredCategories: string[];
  preferredTimes: string[];
  currentRating: number | null;
  peakRating: number | null;
  matchesPlayed: number | null;
  validMatchCount: number | null;
  wins: number | null;
  losses: number | null;
  winRate: number;
  completionScore: number;
  isProfilePublic: boolean;
  allowInvites: boolean;
  showRating: boolean;
  isVerifiedPlayer: boolean;
  /**
   * Waktu login terakhir (ISO 8601) dari `player_profiles.last_seen_at`.
   * Null bila pemain belum pernah login sejak pencatatan ini ada.
   */
  lastSeenAt: string | null;
  /** Total EXP pemain (migration 00073); level diturunkan di sisi klien. */
  totalExp: number;
}

export interface PlayerCity {
  id: string;
  name: string;
  province: string;
  sort_order: number | null;
}

interface PublicPlayerRow {
  user_id: string;
  display_name: string | null;
  full_name: string | null;
  avatar_url: string | null;
  gender: string | null;
  city_id: string | null;
  city_name: string | null;
  province: string | null;
  bio: string | null;
  preferred_hand: string | null;
  backhand: string | null;
  play_frequency: string | null;
  preferred_categories: unknown;
  preferred_times: unknown;
  self_assessed_level: string | null;
  playing_since: string | null;
  completion_score: number | null;
  allow_invites: boolean | null;
  show_rating: boolean | null;
  current_rating: number | string | null;
  peak_rating: number | string | null;
  matches_played: number | null;
  valid_match_count: number | null;
  wins: number | null;
  losses: number | null;
  draws: number | null;
  is_verified_player: boolean | null;
  last_seen_at: string | null;
  total_exp: number | string | null;
}

interface OrderClause {
  column: string;
  ascending: boolean;
  nullsFirst?: boolean;
}

const ORDERING: Record<PublicPlayerOrder, OrderClause[]> = {
  rating: [
    { column: "current_rating", ascending: false },
    { column: "wins", ascending: false },
    { column: "matches_played", ascending: false },
    { column: "display_name", ascending: true },
  ],
  name: [{ column: "display_name", ascending: true }],
  // Terakhir login paling atas. `nullsFirst: false` menaruh pemain yang belum
  // pernah login di paling bawah, bukan di atas.
  last_active: [
    { column: "last_seen_at", ascending: false, nullsFirst: false },
    { column: "display_name", ascending: true },
  ],
  // Level mengikuti tingkat rating: Mahir (tertinggi) → Novice.
  level: [
    { column: "current_rating", ascending: false },
    { column: "display_name", ascending: true },
  ],
} satisfies Record<PublicPlayerOrder, OrderClause[]>;

export type PublicPlayerOrder = "name" | "rating" | "last_active" | "level";

/** Validasi `?order=` dari query string; nilai tak dikenal jadi "name". */
export function normalizePublicPlayerOrder(value: string | null): PublicPlayerOrder {
  return value === "rating" || value === "last_active" || value === "level" ? value : "name";
}

function arrayValue(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string");
  }
  return [];
}

function mapPublicPlayer(row: PublicPlayerRow): PublicPlayer {
  const matchesPlayed = Number(row.matches_played ?? 0);
  const validMatchCount = Number(row.valid_match_count ?? 0);
  const wins = Number(row.wins ?? 0);
  return {
    userId: row.user_id,
    email: null,
    fullName: row.full_name || row.display_name || "Pemain MATCHPOIN",
    displayName: row.display_name || "Pemain MATCHPOIN",
    avatarUrl: row.avatar_url,
    gender: row.gender,
    cityId: row.city_id,
    cityName: row.city_name || "Lokasi belum diisi",
    province: row.province,
    bio: row.bio,
    preferredHand: row.preferred_hand === "left" ? "left" : "right",
    backhand: row.backhand === "one_handed" ? "one_handed" : "two_handed",
    playFrequency: row.play_frequency,
    selfAssessedLevel: row.self_assessed_level,
    playingSince: row.playing_since,
    preferredCategories: arrayValue(row.preferred_categories),
    preferredTimes: arrayValue(row.preferred_times),
    currentRating: row.current_rating === null ? null : Number(row.current_rating),
    peakRating: row.peak_rating === null ? null : Number(row.peak_rating),
    matchesPlayed: row.matches_played === null ? null : matchesPlayed,
    validMatchCount: row.valid_match_count === null ? null : validMatchCount,
    wins: row.wins === null ? null : wins,
    losses: row.losses === null ? null : Number(row.losses),
    winRate: matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0,
    completionScore: Number(row.completion_score ?? 0),
    isProfilePublic: true,
    allowInvites: Boolean(row.allow_invites),
    // MPR setiap pemain terpublish: rating tidak lagi disembunyikan.
    showRating: true,
    isVerifiedPlayer: Boolean(row.is_verified_player),
    lastSeenAt: row.last_seen_at ?? null,
    totalExp: Number(row.total_exp ?? 0),
  };
}

const PUBLIC_PLAYER_COLUMNS_BASE =
  "user_id, display_name, full_name, avatar_url, gender, city_id, city_name, province, bio, preferred_hand, backhand, play_frequency, preferred_categories, preferred_times, self_assessed_level, playing_since, completion_score, allow_invites, show_rating, current_rating, peak_rating, matches_played, valid_match_count, wins, losses, draws, is_verified_player, last_seen_at";

/** Sejak migration 00073 view `public_players` juga memuat `total_exp`. */
const PUBLIC_PLAYER_COLUMNS = `${PUBLIC_PLAYER_COLUMNS_BASE}, total_exp`;

/** Sama seperti di atas tanpa `last_seen_at` (sebelum migration 00035). */
const PUBLIC_PLAYER_COLUMNS_LEGACY = PUBLIC_PLAYER_COLUMNS_BASE.replace(", last_seen_at", "");

/**
 * True bila error muncul karena `last_seen_at` belum ada di view, yaitu ketika
 * migration 00035 belum dijalankan. Hanya kasus itu yang di-fallback, supaya
 * error lain tetap terlihat.
 */
function isMissingLastSeenColumn(error: { message?: string } | null): boolean {
  return Boolean(error?.message && error.message.includes("last_seen_at"));
}

/**
 * True bila error muncul karena `total_exp` belum ada di view, yaitu ketika
 * migration 00073 belum dijalankan.
 */
function isMissingTotalExpColumn(error: { message?: string } | null): boolean {
  return Boolean(error?.message && error.message.includes("total_exp"));
}

function client() {
  // Public data (players view + active cities) only needs the anon key. Using
  // the anon client first keeps /players and /leaderboard working even when the
  // service key is missing or invalid (e.g. a stale Vercel env var).
  const supabase = createPublicClient() ?? createAdminClient();
  if (!supabase) throw new Error("Supabase belum dikonfigurasi (URL/anon key).");
  return supabase;
}

/**
 * Urutan selalu diakhiri `user_id` sebagai tie-breaker unik supaya pemain tidak
 * muncul dua kali / hilang saat berpindah halaman (LIMIT/OFFSET).
 */
function applyOrdering(query: any, order: PublicPlayerOrder) {
  for (const clause of ORDERING[order]) {
    query = query.order(clause.column, {
      ascending: clause.ascending,
      ...(clause.nullsFirst === undefined ? {} : { nullsFirst: clause.nullsFirst }),
    });
  }
  return query.order("user_id", { ascending: true });
}

async function runPublicPlayersQuery(
  limit: number,
  order: PublicPlayerOrder,
  columns: string = PUBLIC_PLAYER_COLUMNS
) {
  return applyOrdering(client().from("public_players").select(columns), order).limit(limit);
}

export async function getPublicPlayers(
  limit: number,
  order: PublicPlayerOrder = "name"
): Promise<PublicPlayer[]> {
  let { data, error } = await runPublicPlayersQuery(limit, order);

  // Sebelum migration 00035, kolom `last_seen_at` belum ada. Jangan sampai
  // seluruh direktori pemain gagal hanya karena info login: ulangi tanpa kolom
  // tersebut dan urutkan menurut nama.
  if (isMissingLastSeenColumn(error)) {
    ({ data, error } = await runPublicPlayersQuery(
      limit,
      order === "last_active" ? "name" : order,
      PUBLIC_PLAYER_COLUMNS_LEGACY
    ));
  }

  if (error) throw new Error(`Gagal memuat daftar pemain: ${error.message}`);
  return ((data ?? []) as unknown as PublicPlayerRow[]).map(mapPublicPlayer);
}

export interface PublicPlayerFilters {
  search?: string | null;
  /** Nama provinsi; "all"/kosong berarti tanpa filter. */
  province?: string | null;
  /** ID kota; "all"/kosong berarti tanpa filter. */
  cityId?: string | null;
  /** Level MPR (novice/beginner/intermediate/upper-intermediate/advanced); "all" = tanpa filter. */
  level?: string | null;
  /** Sembunyikan satu pemain (biasanya diri sendiri) dari hasil. */
  excludeUserId?: string | null;
}

export interface PublicPlayerPageQuery extends PublicPlayerFilters {
  page: number;
  pageSize: number;
  order: PublicPlayerOrder;
}

export interface PublicPlayerPageResult {
  players: PublicPlayer[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Membersihkan kata kunci pencarian sebelum masuk ke filter PostgREST.
 * Koma/tanda kurung/wildcard adalah sintaks filter, jadi dibuang agar input
 * pengguna tidak bisa merusak query.
 */
export function sanitizePlayerSearch(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .slice(0, 80)
    .replace(/[,()*%\\"]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function applyPublicPlayerFilters(query: any, filters: PublicPlayerFilters) {
  // Akun hasil seed (is_dummy) tidak ditampilkan di permukaan publik: direktori
  // pemain, leaderboard, dan pencarian chat. Lookup internal (nama peserta di
  // kartu/riwayat laga) tidak memakai filter ini, jadi riwayat tetap terbaca.
  query = query.eq("is_dummy", false);

  const search = sanitizePlayerSearch(filters.search);
  if (search) {
    const pattern = `%${search}%`;
    query = query.or(
      `display_name.ilike.${pattern},full_name.ilike.${pattern},bio.ilike.${pattern}`
    );
  }

  const province = filters.province?.trim();
  if (province && province !== "all") {
    query = query.eq("province", province);
  }

  const cityId = filters.cityId?.trim();
  if (cityId && cityId !== "all") {
    query = query.eq("city_id", cityId);
  }

  const level = filters.level?.trim().toLowerCase();
  if (level && level !== "all") {
    const tier = RATING_TIERS.find((item) => item.level === level);
    if (tier) {
      query = query.gte("current_rating", tier.min);
      if (tier.max !== null) query = query.lte("current_rating", tier.max);
    }
  }

  const exclude = filters.excludeUserId?.trim();
  if (exclude) {
    query = query.neq("user_id", exclude);
  }

  return query;
}

/**
 * Paginasi server-side (COUNT + LIMIT/OFFSET) dengan filter yang sama untuk
 * keduanya. Halaman di luar rentang dijepit ke halaman terakhir yang valid.
 *
 * COUNT dan pembacaan baris dikirim bersamaan: keduanya hanya butuh filter dan
 * nomor halaman yang diminta. Sebelumnya COUNT ditunggu lebih dulu, sehingga
 * satu halaman pemain membayar dua putaran database secara berurutan.
 */
export async function queryPublicPlayerPage(
  options: PublicPlayerPageQuery
): Promise<PublicPlayerPageResult> {
  const pageSize = Math.min(
    Math.max(1, Math.trunc(options.pageSize || PLAYERS_PAGE_SIZE)),
    PLAYERS_MAX_PAGE_SIZE
  );
  const filters: PublicPlayerFilters = {
    search: options.search,
    province: options.province,
    cityId: options.cityId,
    level: options.level,
    excludeUserId: options.excludeUserId,
  };

  const requestedPage = Math.max(1, Math.trunc(options.page || 1));
  const requestedFrom = pageOffset(requestedPage, pageSize);

  const readPage = async (from: number) => {
    const to = from + pageSize - 1;
    let result = await applyOrdering(
      applyPublicPlayerFilters(client().from("public_players").select(PUBLIC_PLAYER_COLUMNS), filters),
      options.order
    ).range(from, to);

    // Sebelum migration 00073, kolom `total_exp` belum ada: ulangi tanpa kolom
    // tersebut supaya halaman tetap tampil.
    if (isMissingTotalExpColumn(result.error)) {
      result = await applyOrdering(
        applyPublicPlayerFilters(client().from("public_players").select(PUBLIC_PLAYER_COLUMNS_BASE), filters),
        options.order
      ).range(from, to);
    }

    // Sebelum migration 00035, kolom `last_seen_at` belum ada: ulangi tanpa
    // kolom tersebut (dan tanpa urutan login) supaya halaman tetap tampil.
    if (isMissingLastSeenColumn(result.error)) {
      result = await applyOrdering(
        applyPublicPlayerFilters(
          client().from("public_players").select(PUBLIC_PLAYER_COLUMNS_LEGACY),
          filters
        ),
        options.order === "last_active" ? "name" : options.order
      ).range(from, to);
    }

    return result;
  };

  const [countResult, firstPageResult] = await Promise.all([
    applyPublicPlayerFilters(
      client().from("public_players").select("user_id", { count: "exact", head: true }),
      filters
    ),
    readPage(requestedFrom),
  ]);

  if (countResult.error) {
    throw new Error(`Gagal menghitung daftar pemain: ${countResult.error.message}`);
  }

  const total = countResult.count ?? 0;
  const totalPages = totalPagesFor(total, pageSize);
  const page = clampPage(options.page, totalPages);

  // Hanya bila nomor halaman dijepit (mis. ?page=999) baris perlu dibaca ulang.
  let data = firstPageResult.data;
  let error = firstPageResult.error;
  if (page !== requestedPage) {
    ({ data, error } = await readPage(pageOffset(page, pageSize)));
  }

  if (error) throw new Error(`Gagal memuat daftar pemain: ${error.message}`);

  return {
    players: ((data ?? []) as unknown as PublicPlayerRow[]).map(mapPublicPlayer),
    total,
    page,
    pageSize,
    totalPages,
  };
}

export async function getPublicPlayer(userId: string): Promise<PublicPlayer | null> {
  let { data, error } = await client()
    .from("public_players")
    .select(PUBLIC_PLAYER_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle();

  if (isMissingTotalExpColumn(error)) {
    ({ data, error } = await client()
      .from("public_players")
      .select(PUBLIC_PLAYER_COLUMNS_BASE)
      .eq("user_id", userId)
      .maybeSingle());
  }

  if (isMissingLastSeenColumn(error)) {
    ({ data, error } = await client()
      .from("public_players")
      .select(PUBLIC_PLAYER_COLUMNS_LEGACY)
      .eq("user_id", userId)
      .maybeSingle());
  }

  if (error) throw new Error(`Gagal memuat profil pemain: ${error.message}`);
  return data ? mapPublicPlayer(data as PublicPlayerRow) : null;
}

// Cities change rarely: cache the list for an hour across requests.
export const getActiveCities = unstable_cache(
  async (): Promise<PlayerCity[]> => {
    const { data, error } = await client()
      .from("cities")
      .select("id, name, province, sort_order")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("province", { ascending: true })
      .order("name", { ascending: true });
    if (error) throw new Error(`Gagal memuat kota: ${error.message}`);
    return (data ?? []) as PlayerCity[];
  },
  ["active-cities"],
  { revalidate: 3600, tags: ["cities"] }
);
