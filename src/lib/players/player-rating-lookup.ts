import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";

export type PlayerRatingMap = Map<string, number>;

const CHUNK_SIZE = 200;

function chunk<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

function uniqueIds(userIds: Iterable<string | null | undefined>): string[] {
  const ids = new Set<string>();
  for (const id of Array.from(userIds)) {
    if (typeof id === "string" && id.trim()) ids.add(id.trim());
  }
  return Array.from(ids);
}

function toRating(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const rating = Number(value);
  return Number.isFinite(rating) ? rating : null;
}

/**
 * Rating (MPR) untuk sekumpulan pemain dalam satu batch.
 *
 * Sumber utama adalah view `public_players` yang sudah dipakai seluruh halaman
 * publik. Pemain yang tidak muncul di view (profil privat) dilengkapi dari
 * `player_ratings` lewat service role. Kegagalan tidak pernah dilempar: nama
 * pemain tetap bisa ditampilkan tanpa rating.
 */
export async function getPlayerRatings(
  userIds: Iterable<string | null | undefined>
): Promise<PlayerRatingMap> {
  const ratings: PlayerRatingMap = new Map();
  const ids = uniqueIds(userIds);
  if (ids.length === 0) return ratings;

  try {
    const supabase = createClient();
    for (const group of chunk(ids, CHUNK_SIZE)) {
      const { data, error } = await supabase
        .from("public_players")
        .select("user_id, current_rating")
        .in("user_id", group);
      if (error) throw error;
      for (const row of (data ?? []) as Array<{
        user_id: string;
        current_rating: number | string | null;
      }>) {
        const rating = toRating(row.current_rating);
        if (rating !== null) ratings.set(row.user_id, rating);
      }
    }
  } catch (error) {
    logError("player-ratings.public", error);
  }

  const missing = ids.filter((id) => !ratings.has(id));
  if (missing.length === 0) return ratings;

  const admin = createAdminClient();
  if (!admin) return ratings;

  try {
    for (const group of chunk(missing, CHUNK_SIZE)) {
      const { data, error } = await admin
        .from("player_ratings")
        .select("user_id, current_rating")
        .in("user_id", group);
      if (error) throw error;
      for (const row of (data ?? []) as Array<{
        user_id: string;
        current_rating: number | string | null;
      }>) {
        const rating = toRating(row.current_rating);
        if (rating !== null) ratings.set(row.user_id, rating);
      }
    }
  } catch (error) {
    logError("player-ratings.fallback", error);
  }

  return ratings;
}

/** Rating satu pemain dari map; null bila tidak ada. */
export function ratingOf(
  ratings: PlayerRatingMap | null | undefined,
  userId: string | null | undefined
): number | null {
  if (!ratings || !userId) return null;
  return ratings.get(userId) ?? null;
}
