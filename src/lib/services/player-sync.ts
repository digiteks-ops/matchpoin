import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";
import { MPR_STARTING_RATING } from "@/lib/rating/mpr-core.mjs";
import type { SkillLevel } from "@/types/database.types";

export interface PlayerSyncResult {
  created: boolean;
  skipped: boolean;
  viaAdmin: boolean;
}

function fallbackName(email: string, fullName?: string): string {
  const trimmed = fullName?.trim();
  if (trimmed) return trimmed;
  return email.split("@")[0] || "Pemain";
}

/**
 * Ensures public.users, player_profiles and player_ratings rows exist for a user.
 *
 * The anon key cannot insert into public.users (no RLS INSERT policy), so the
 * service role is used when available. When it is not configured the function
 * returns `skipped` and the caller can fall back to the client-side sync.
 */
export async function ensurePlayerRecords(
  userId: string,
  email: string,
  fullName?: string,
  startingLevel?: SkillLevel
): Promise<PlayerSyncResult> {
  const admin = createAdminClient();
  if (!admin) {
    return { created: false, skipped: true, viaAdmin: false };
  }

  const displayName = fallbackName(email, fullName);

  // Ketiga pembacaan tidak saling bergantung. Dibaca bersamaan supaya
  // onboarding cukup satu putaran jaringan, bukan tiga.
  const [userResult, profileResult, ratingResult] = await Promise.all([
    admin.from("users").select("id").eq("id", userId).maybeSingle(),
    admin.from("player_profiles").select("user_id").eq("user_id", userId).maybeSingle(),
    admin
      .from("player_ratings")
      .select("user_id, matches_played, starting_rating_set_at")
      .eq("user_id", userId)
      .maybeSingle(),
  ]);

  if (userResult.error) {
    logError("onboarding.users", userResult.error, { userId });
    return { created: false, skipped: true, viaAdmin: true };
  }

  const existingUser = userResult.data;
  const existingProfile = profileResult.data;
  const existingRating = ratingResult.data;

  // Rating awal selalu 1000 untuk semua pemain baru. Kategori tidak lagi
  // dipilih saat mendaftar, jadi startingLevel tidak memengaruhi rating.
  const startingRating = MPR_STARTING_RATING;

  const writes: Promise<unknown>[] = [];

  if (!existingUser) {
    writes.push(
      (async () => {
        const { error: insertError } = await admin.from("users").insert({
          id: userId,
          email,
          full_name: displayName,
          timezone: "Asia/Makassar",
          locale: "id",
        });
        if (insertError) logError("onboarding.insert_user", insertError, { userId });
      })()
    );
  }

  if (!existingProfile) {
    writes.push(
      (async () => {
        const { error: profileError } = await admin.from("player_profiles").insert({
          user_id: userId,
          display_name: displayName,
          is_profile_public: true,
          profile_visibility: "public",
          preferred_hand: "right",
          backhand: "two_handed",
          play_frequency: "weekly",
          self_assessed_level: "beginner",
          completion_score: 40,
        });
        if (profileError) logError("onboarding.insert_profile", profileError, { userId });
      })()
    );
  }

  if (!existingRating) {
    writes.push(
      (async () => {
        const { error: ratingError } = await admin.from("player_ratings").insert({
          user_id: userId,
          current_rating: startingRating,
          peak_rating: startingRating,
          matches_played: 0,
          wins: 0,
          losses: 0,
          draws: 0,
          starting_rating_set_at: new Date().toISOString(),
        });
        if (ratingError) logError("onboarding.insert_rating", ratingError, { userId });
      })()
    );
  } else if (existingRating.matches_played === 0 && !existingRating.starting_rating_set_at) {
    // Baris lama bisa dibuat trigger signup tanpa penanda kategori.
    // Rating pemain lama TIDAK ditimpa; cukup tandai agar tidak ada
    // permintaan memilih kategori awal lagi.
    writes.push(
      (async () => {
        const { error: ratingError } = await admin
          .from("player_ratings")
          .update({ starting_rating_set_at: new Date().toISOString() })
          .eq("user_id", userId)
          .is("starting_rating_set_at", null)
          .eq("matches_played", 0);
        if (ratingError) logError("onboarding.update_rating", ratingError, { userId });
      })()
    );
  }

  await Promise.all(writes);

  return { created: !existingUser, skipped: false, viaAdmin: true };
}

export const ensurePlayerRecordsServer = ensurePlayerRecords;

/**
 * Mencatat "terakhir login" dari sisi server (dipakai callback OAuth).
 *
 * Memakai service role karena baris `player_profiles` pemain baru saja dibuat
 * dan cookie sesi belum tentu sudah terkirim ke `auth.uid()`. Best effort:
 * kegagalan dicatat di log, tidak pernah dilempar ke pemanggil.
 */
export async function recordLastSeenServer(userId: string): Promise<boolean> {
  const admin = createAdminClient();
  if (!admin) return false;

  const { error } = await admin
    .from("player_profiles")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("user_id", userId);

  if (error) {
    logError("onboarding.record_last_seen", error, { userId });
    return false;
  }
  return true;
}