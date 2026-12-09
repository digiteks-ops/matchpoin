import { readErrorMessage } from "@/lib/errors";

export interface SupabasePublicPlayer {
  userId: string;
  fullName: string;
  displayName: string;
  avatarUrl: string | null;
  gender: "male" | "female" | "other" | "prefer_not_to_say" | null;
  cityId: string | null;
  cityName: string;
  province: string | null;
  bio: string | null;
  preferredHand: "right" | "left";
  backhand: "one_handed" | "two_handed";
  playFrequency: "daily" | "weekly" | "biweekly" | "monthly" | "occasional" | null;
  selfAssessedLevel:
    | "novice"
    | "beginner"
    | "intermediate"
    | "upper-intermediate"
    | "advanced"
    | null;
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
  /** Waktu login terakhir (ISO 8601); null bila belum pernah tercatat. */
  lastSeenAt: string | null;
  /** Total EXP pemain (level diturunkan di sisi klien); null bila view lama. */
  totalExp?: number | null;
}

export interface SupabasePlayerCity {
  id: string;
  name: string;
  province: string;
  sort_order: number | null;
}

interface PlayerListResponse {
  success: boolean;
  players: SupabasePublicPlayer[];
  cities: SupabasePlayerCity[];
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  message?: string;
}

interface PlayerDetailResponse {
  success: boolean;
  player: SupabasePublicPlayer;
  message?: string;
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  return readErrorMessage(response, fallback);
}

export type PublicPlayerOrder = "name" | "rating" | "last_active" | "level";

export interface PublicPlayerPageQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  province?: string;
  cityId?: string;
  level?: string;
  order?: PublicPlayerOrder;
  /** ID pemain yang disembunyikan (diri sendiri saat sudah login). */
  excludeUserId?: string;
}

export interface PublicPlayerPage {
  players: SupabasePublicPlayer[];
  cities: SupabasePlayerCity[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export async function fetchPublicPlayerPage(
  query: PublicPlayerPageQuery = {}
): Promise<PublicPlayerPage> {
  const params = new URLSearchParams();
  if (query.page !== undefined) params.set("page", String(query.page));
  if (query.pageSize !== undefined) params.set("limit", String(query.pageSize));
  if (query.search) params.set("search", query.search);
  if (query.province) params.set("province", query.province);
  if (query.cityId) params.set("city", query.cityId);
  if (query.level) params.set("level", query.level);
  if (query.order) params.set("order", query.order);
  if (query.excludeUserId) params.set("exclude", query.excludeUserId);

  const response = await fetch(`/api/players?${params}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Gagal memuat daftar pemain."));
  }
  const result = (await response.json()) as PlayerListResponse;
  if (!result.success || !Array.isArray(result.players) || !Array.isArray(result.cities)) {
    throw new Error(result.message || "Respons daftar pemain tidak valid.");
  }
  return {
    players: result.players,
    cities: result.cities,
    page: result.page ?? 1,
    pageSize: result.pageSize ?? query.pageSize ?? result.players.length,
    total: result.total ?? result.players.length,
    totalPages: result.totalPages ?? 1,
  };
}

export async function fetchPublicPlayers(
  limit: number,
  order: PublicPlayerOrder = "name"
): Promise<{ players: SupabasePublicPlayer[]; cities: SupabasePlayerCity[] }> {
  const query = new URLSearchParams({ limit: String(limit), order });
  const response = await fetch(`/api/players?${query}`, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Gagal memuat daftar pemain."));
  }
  const result = (await response.json()) as PlayerListResponse;
  if (!result.success || !Array.isArray(result.players) || !Array.isArray(result.cities)) {
    throw new Error(result.message || "Respons daftar pemain tidak valid.");
  }
  return { players: result.players, cities: result.cities };
}

export async function fetchPublicPlayer(userId: string): Promise<SupabasePublicPlayer | null> {
  const response = await fetch(`/api/players/${encodeURIComponent(userId)}`, {
    cache: "no-store",
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    throw new Error(await errorMessage(response, "Gagal memuat profil pemain."));
  }
  const result = (await response.json()) as PlayerDetailResponse;
  if (!result.success || !result.player || typeof result.player.userId !== "string") {
    throw new Error(result.message || "Respons profil pemain tidak valid.");
  }
  return result.player;
}
