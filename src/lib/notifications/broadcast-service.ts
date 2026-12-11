import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPlatformAccountId } from "@/lib/community/platform-account";
import { logError } from "@/lib/errors";
import { SITE_URL } from "@/lib/site-config";
import { normalizeWhatsappNumber } from "./whatsapp-core.mjs";
import { enqueueBroadcastMessage, getRemainingGlobalQuota } from "./whatsapp-outbox";
import {
  buildBroadcastBody,
  filterRecipientsByRating,
  parseRatingRange,
  renderBroadcastTemplate,
  validateBroadcastInput,
} from "./broadcast-core.mjs";
import type { BroadcastRatingRange } from "./broadcast-core.mjs";

/**
 * Broadcast WhatsApp khusus Super Admin.
 *
 * Alur:
 *   1. `resolveBroadcastRecipients` mengumpulkan penerima sesuai mode
 *      (seluruh user / per komunitas), menandai yang tidak layak kirim
 *      (tanpa nomor, opt-out), lalu menerapkan rentang rating opsional.
 *   2. `sendBroadcast` mengantrekan pesan ke `whatsapp_outbox` (yang sudah
 *      menghormati opt-out + nomor) dan mengembalikan ringkasan. Pengiriman
 *      tetap dicicil `processOutbox` dengan jeda 3–8 detik.
 */

export interface BroadcastRecipient {
  userId: string;
  name: string;
  phoneMasked: string | null;
  rating: number | null;
  communityName: string | null;
  eligible: boolean;
  reason: string | null;
}

export interface BroadcastPreviewResult {
  mode: "all" | "communities";
  recipients: BroadcastRecipient[];
  eligibleCount: number;
  skippedCount: number;
  ratingRange: BroadcastRatingRange;
  /** Estimasi jam memproses antrean pada batas 60/jam. */
  estimatedHours: number;
  remainingGlobalQuota: number;
}

export interface BroadcastSendResult extends BroadcastPreviewResult {
  queued: number;
  failedToQueue: number;
  gatewayActive: boolean;
}

export interface BroadcastInput {
  mode?: string | null;
  message?: string | null;
  communityIds?: unknown;
  ratingMin?: unknown;
  ratingMax?: unknown;
}

interface UserRow {
  id: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  wa_opt_out: boolean | null;
}

interface RatingRow {
  user_id: string;
  current_rating: number | string | null;
}

type AdminClient = NonNullable<ReturnType<typeof createAdminClient>>;

function maskPhone(value: string | null): string | null {
  const normalized = normalizeWhatsappNumber(value ?? "");
  if (!normalized) return null;
  const local = `0${normalized.slice(2)}`;
  if (local.length <= 7) return `${local.slice(0, 2)}****`;
  return `${local.slice(0, 4)}****${local.slice(-3)}`;
}

function chunkValues(values: string[], size: number): string[][] {
  const result: string[][] = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

async function loadRatings(
  client: AdminClient,
  userIds: string[]
): Promise<Map<string, number | null>> {
  const ratings = new Map<string, number | null>();
  for (const group of chunkValues(userIds, 200)) {
    const { data, error } = await client
      .from("player_ratings")
      .select("user_id, current_rating")
      .in("user_id", group);
    if (error) {
      logError("broadcast.ratings", error);
      continue;
    }
    for (const row of (data ?? []) as RatingRow[]) {
      const numeric = row.current_rating === null ? null : Number(row.current_rating);
      ratings.set(row.user_id, Number.isFinite(numeric) ? numeric : null);
    }
  }
  return ratings;
}

async function loadAllUsers(
  client: AdminClient,
  platformUserId: string | null
): Promise<UserRow[]> {
  const rows: UserRow[] = [];
  const pageSize = 1000;
  for (let from = 0; from < 20000; from += pageSize) {
    const { data, error } = await client
      .from("users")
      .select("id, full_name, email, phone, wa_opt_out")
      .order("created_at", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) {
      logError("broadcast.users", error);
      break;
    }
    const batch = (data ?? []) as UserRow[];
    rows.push(...batch);
    if (batch.length < pageSize) break;
  }
  return rows.filter((row) => row.id !== platformUserId);
}

async function loadUsersByIds(
  client: AdminClient,
  userIds: string[]
): Promise<UserRow[]> {
  const rows: UserRow[] = [];
  for (const group of chunkValues(userIds, 200)) {
    const { data, error } = await client
      .from("users")
      .select("id, full_name, email, phone, wa_opt_out")
      .in("id", group);
    if (error) {
      logError("broadcast.users.by_ids", error);
      continue;
    }
    rows.push(...((data ?? []) as UserRow[]));
  }
  return rows;
}

async function loadCommunityMembers(
  client: AdminClient,
  communityIds: string[],
  platformUserId: string | null
): Promise<Map<string, string | null>> {
  const members = new Map<string, string | null>();
  if (communityIds.length === 0) return members;

  const { data: communities, error: communityError } = await client
    .from("communities")
    .select("id, name")
    .in("id", communityIds);
  if (communityError) {
    logError("broadcast.communities", communityError);
  }
  const nameById = new Map(
    ((communities ?? []) as { id: string; name: string }[]).map((row) => [row.id, row.name])
  );

  for (const group of chunkValues(communityIds, 100)) {
    const { data, error } = await client
      .from("community_members")
      .select("community_id, user_id")
      .in("community_id", group)
      .eq("status", "approved");
    if (error) {
      logError("broadcast.community_members", error);
      continue;
    }
    for (const row of (data ?? []) as { community_id: string; user_id: string }[]) {
      if (row.user_id === platformUserId) continue;
      if (!members.has(row.user_id)) {
        members.set(row.user_id, nameById.get(row.community_id) ?? null);
      }
    }
  }
  return members;
}

function toRecipients(
  users: UserRow[],
  ratings: Map<string, number | null>,
  communityNameById: Map<string, string | null>
): BroadcastRecipient[] {
  return users.map((user) => {
    const phone = normalizeWhatsappNumber(user.phone ?? "");
    const optOut = Boolean(user.wa_opt_out);
    let eligible = true;
    let reason: string | null = null;
    if (!phone) {
      eligible = false;
      reason = "nomor-tidak-ada";
    } else if (optOut) {
      eligible = false;
      reason = "opt-out";
    }
    return {
      userId: user.id,
      name: user.full_name || user.email || "Pemain",
      phoneMasked: maskPhone(user.phone),
      rating: ratings.get(user.id) ?? null,
      communityName: communityNameById.get(user.id) ?? null,
      eligible,
      reason,
    };
  });
}

export async function resolveBroadcastRecipients(
  input: BroadcastInput
): Promise<BroadcastPreviewResult> {
  const validation = validateBroadcastInput(input);
  if (!validation.ok) {
    throw new Error(validation.errors[0] ?? "Data broadcast tidak valid.");
  }

  const client = createAdminClient();
  if (!client) throw new Error("Konfigurasi server belum lengkap.");

  const platformUserId = await getPlatformAccountId().catch(() => null);
  const range = parseRatingRange(
    validation.ratingRange.min,
    validation.ratingRange.max
  );

  let recipients: BroadcastRecipient[];

  if (validation.mode === "communities") {
    const members = await loadCommunityMembers(client, validation.communityIds, platformUserId);
    const userIds = Array.from(members.keys());
    const [users, ratings] = await Promise.all([
      loadUsersByIds(client, userIds),
      loadRatings(client, userIds),
    ]);
    recipients = toRecipients(users, ratings, members);
  } else {
    const users = await loadAllUsers(client, platformUserId);
    const ratings = await loadRatings(
      client,
      users.map((user) => user.id)
    );
    recipients = toRecipients(users, ratings, new Map());
  }

  // Dedupe lagi untuk jaga-jaga bila ada user ganda antar-komunitas.
  const unique = new Map(recipients.map((recipient) => [recipient.userId, recipient]));
  recipients = filterRecipientsByRating(Array.from(unique.values()), range);

  const eligibleCount = recipients.filter((recipient) => recipient.eligible).length;
  const remainingGlobalQuota = await getRemainingGlobalQuota().catch(() => 0);
  const estimatedHours = eligibleCount <= 60 ? 0 : Math.ceil((eligibleCount - 60) / 60);

  return {
    mode: validation.mode,
    recipients,
    eligibleCount,
    skippedCount: recipients.length - eligibleCount,
    ratingRange: range,
    estimatedHours,
    remainingGlobalQuota,
  };
}

/**
 * Antrekan broadcast. Hanya penerima `eligible` yang diantrekan; pesan
 * dirender per penerima agar variabel `{nama}`/`{komunitas}` terisi.
 */
export async function sendBroadcast(
  actorId: string,
  input: BroadcastInput
): Promise<BroadcastSendResult> {
  const preview = await resolveBroadcastRecipients(input);
  const template = typeof input.message === "string" ? input.message.trim() : "";
  const eligible = preview.recipients.filter((recipient) => recipient.eligible);

  let queued = 0;
  let failedToQueue = 0;
  let gatewayActive = true;

  for (const recipient of eligible) {
    const body = buildBroadcastBody(
      renderBroadcastTemplate(template, {
        name: recipient.name,
        communityName: recipient.communityName,
        siteUrl: SITE_URL,
      })
    );
    const result = await enqueueBroadcastMessage({
      userId: recipient.userId,
      body,
      createdBy: actorId,
    });
    if (result.queued) {
      queued += 1;
    } else {
      failedToQueue += 1;
      if (result.reason === "gateway-nonaktif") gatewayActive = false;
    }
  }

  return { ...preview, queued, failedToQueue, gatewayActive };
}

/** Daftar komunitas untuk dropdown broadcast Super Admin. */
export async function listBroadcastCommunities(): Promise<
  Array<{ id: string; name: string; memberCount: number }>
> {
  const client = createAdminClient();
  if (!client) return [];

  const { data: communities, error } = await client
    .from("communities")
    .select("id, name")
    .order("name", { ascending: true })
    .limit(500);
  if (error) {
    logError("broadcast.list_communities", error);
    return [];
  }
  const rows = (communities ?? []) as { id: string; name: string }[];
  if (rows.length === 0) return [];

  const platformUserId = await getPlatformAccountId().catch(() => null);
  const counts = new Map<string, number>();
  const ids = rows.map((row) => row.id);
  for (const group of chunkValues(ids, 100)) {
    const query = client
      .from("community_members")
      .select("community_id, user_id")
      .in("community_id", group)
      .eq("status", "approved");
    const { data, error: memberError } = await query;
    if (memberError) {
      logError("broadcast.list_communities.members", memberError);
      continue;
    }
    for (const row of (data ?? []) as { community_id: string; user_id: string }[]) {
      if (row.user_id === platformUserId) continue;
      counts.set(row.community_id, (counts.get(row.community_id) ?? 0) + 1);
    }
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    memberCount: counts.get(row.id) ?? 0,
  }));
}
