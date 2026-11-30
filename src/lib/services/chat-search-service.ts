import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { queryPublicPlayerPage } from "@/lib/supabase/public-player-service";
import { signAvatarUrls } from "@/lib/storage/supabase";
import { logError } from "@/lib/errors";

/**
 * Search targets for the floating chat widget.
 *
 * Everyone who appears in the public player directory can be found here; hosts
 * are the same players carrying the `host` role. The directory view already
 * hides private profiles and admin accounts, so this service never widens the
 * set of people a player could otherwise discover.
 */

export type ChatSearchRole = "all" | "host";

export interface ChatSearchTarget {
  userId: string;
  name: string;
  rating: number | null;
  avatarUrl: string | null;
  cityName: string | null;
  isHost: boolean;
}

export const CHAT_SEARCH_MIN_QUERY = 2;
export const CHAT_SEARCH_MAX_QUERY = 80;
export const CHAT_SEARCH_DEFAULT_LIMIT = 20;
export const CHAT_SEARCH_MAX_LIMIT = 30;

export function normalizeChatSearchRole(value: string | null | undefined): ChatSearchRole {
  return value === "host" ? "host" : "all";
}

export function normalizeChatSearchLimit(value: string | number | null | undefined): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return CHAT_SEARCH_DEFAULT_LIMIT;
  const truncated = Math.trunc(parsed);
  if (truncated < 1) return CHAT_SEARCH_DEFAULT_LIMIT;
  return Math.min(truncated, CHAT_SEARCH_MAX_LIMIT);
}

/** Trim and cap the keyword; shorter than the minimum returns an empty string. */
export function normalizeChatSearchQuery(value: string | null | undefined): string {
  const query = (value ?? "").replace(/\s+/g, " ").trim().slice(0, CHAT_SEARCH_MAX_QUERY);
  return query.length >= CHAT_SEARCH_MIN_QUERY ? query : "";
}

/**
 * Find players/hosts by name. Host flags come from `user_roles` through the
 * service client because RLS only exposes a player's own roles; the extra read
 * is limited to the ids already returned by the public directory.
 */
export async function searchChatTargets(options: {
  query: string;
  excludeUserId: string;
  role?: string | null;
  limit?: string | number | null;
}): Promise<ChatSearchTarget[]> {
  const query = normalizeChatSearchQuery(options.query);
  if (!query) return [];

  const role = normalizeChatSearchRole(options.role);
  const limit = normalizeChatSearchLimit(options.limit);
  // When only hosts are requested the list is filtered after the read, so
  // fetch a wider page to keep enough matches.
  const fetchSize = role === "host" ? CHAT_SEARCH_MAX_LIMIT : limit;

  const page = await queryPublicPlayerPage({
    page: 1,
    pageSize: fetchSize,
    order: "last_active",
    search: query,
    excludeUserId: options.excludeUserId,
  });

  const hostIds = await getHostIds(page.players.map((player) => player.userId));
  const signedAvatars = await signAvatarUrls(page.players.map((player) => player.avatarUrl));

  const targets = page.players.map((player, index) => ({
    userId: player.userId,
    name: player.displayName,
    rating: player.currentRating,
    avatarUrl: signedAvatars[index] ?? null,
    cityName: player.cityName || null,
    isHost: hostIds.has(player.userId),
  }));

  return (role === "host" ? targets.filter((target) => target.isHost) : targets).slice(0, limit);
}

async function getHostIds(userIds: string[]): Promise<Set<string>> {
  const result = new Set<string>();
  if (userIds.length === 0) return result;

  const admin = createAdminClient();
  if (!admin) return result;

  const { data, error } = await admin
    .from("user_roles")
    .select("user_id, revoked_at, roles ( code )")
    .in("user_id", userIds)
    .is("revoked_at", null);

  if (error) {
    // Host badges are cosmetic; the search still works without them.
    logError("chat.search.hosts", error);
    return result;
  }

  for (const row of data ?? []) {
    const roles = (row as { roles?: { code?: string } | Array<{ code?: string }> }).roles;
    const codes = Array.isArray(roles) ? roles.map((role) => role.code) : [roles?.code];
    if (codes.includes("host")) {
      result.add((row as { user_id: string }).user_id);
    }
  }

  return result;
}