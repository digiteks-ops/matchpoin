import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { matchProofObjectExists, signMatchProofUrls } from "@/lib/storage/supabase";
import {
  notifyResultConfirmed,
  notifyResultDisputed,
  notifyResultResolved,
  notifyResultSubmitted,
} from "@/lib/notifications/notification-service";
import { notifyResultSubmittedViaWhatsapp } from "@/lib/notifications/whatsapp-service";
import { logError } from "@/lib/errors";
import {
  disputeDeadlineFrom,
  isDisputeWindowOpen,
  normalizeResultViewStatus,
} from "@/lib/matches/result-status-core.mjs";
import {
  calculateSinglesMatchRating,
  calculateDoublesMatchRating,
  type PlayerRatingState,
  type RatingChangeResult,
} from "@/lib/rating/rating-engine";
import { MPR_DEFAULT_RATING } from "@/lib/rating/mpr-core.mjs";

export type MatchFormat = "singles" | "doubles" | "mixed_doubles";

export interface SubmitMatchResultInput {
  matchId: string;
  team1Score: number;
  team2Score: number;
  winnerTeam: 1 | 2;
  /** Object key foto bukti di bucket privat `match-proofs`. */
  photoProofPaths?: string[];
  /** Tautan lama (bucket publik) — dipertahankan untuk kompatibilitas data. */
  photoUrls?: string[];
}

export interface MatchResultRow {
  id: string;
  match_id: string;
  team1_score: number | null;
  team2_score: number | null;
  winner_team: number | null;
  submitted_by: string | null;
  status: string;
  submitted_at: string | null;
  confirmed_at: string | null;
  disputed_at: string | null;
  is_walkover?: boolean | null;
  metadata: Record<string, unknown> | null;
  created_at?: string;
  updated_at?: string;
}

export interface MatchResultView {
  id: string;
  matchId: string;
  team1Score: number;
  team2Score: number;
  winnerTeam: 1 | 2;
  submittedBy: string | null;
  status: "pending" | "confirmed" | "under_review" | "rejected";
  submittedAt: string | null;
  confirmedAt: string | null;
  disputedAt: string | null;
  disputeDeadline: string | null;
  disputeReason: string | null;
  resolutionReason: string | null;
  photoUrls: string[];
  /** Object key foto bukti di bucket privat; ditandatangani saat dibaca. */
  photoProofPaths: string[];
  /**
   * URL siap tampil untuk peserta/admin. Diisi oleh `hydrateMatchResultPhotos`
   * setelah server memverifikasi bahwa penonton berhak melihat foto.
   */
  signedPhotoUrls?: string[];
}

export interface RatingChangeSummary {
  userId: string;
  oldRating: number;
  newRating: number;
  delta: number;
}

export interface ApplyRatingResponse {
  success: boolean;
  message: string;
  isDuplicate: boolean;
  results: RatingChangeSummary[];
}

function metadataObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** rating_history.change_reason is varchar(50); keep reasons within that limit. */
const CHANGE_REASON_MAX_LENGTH = 50;

function truncateReason(reason: string): string {
  return reason.length <= CHANGE_REASON_MAX_LENGTH
    ? reason
    : `${reason.slice(0, CHANGE_REASON_MAX_LENGTH - 1).trimEnd()}\u2026`;
}

function formatCategory(category: string): MatchFormat {
  if (category === "mens_singles" || category === "womens_singles") return "singles";
  if (category === "mixed_doubles") return "mixed_doubles";
  return "doubles";
}

export function toMatchResultView(row: MatchResultRow): MatchResultView {
  const meta = metadataObject(row.metadata);
  const deadline =
    typeof meta.dispute_deadline === "string" ? meta.dispute_deadline : null;
  const status = normalizeResultViewStatus(row.status);

  const photoUrls = Array.isArray(meta.photo_urls)
    ? (meta.photo_urls as unknown[]).filter((u): u is string => typeof u === "string")
    : [];

  const photoProofPaths = Array.isArray(meta.photo_proofs)
    ? (meta.photo_proofs as unknown[]).filter((u): u is string => typeof u === "string")
    : [];

  return {
    id: row.id,
    matchId: row.match_id,
    team1Score: row.team1_score ?? 0,
    team2Score: row.team2_score ?? 0,
    winnerTeam: row.winner_team === 2 ? 2 : 1,
    submittedBy: row.submitted_by,
    status,
    submittedAt: row.submitted_at,
    confirmedAt: row.confirmed_at,
    disputedAt: row.disputed_at,
    disputeDeadline: deadline,
    disputeReason: typeof meta.dispute_reason === "string" ? meta.dispute_reason : null,
    resolutionReason:
      typeof meta.resolution_reason === "string" ? meta.resolution_reason : null,
    photoUrls,
    photoProofPaths,
  };
}

async function getMatchContext(matchId: string, client?: SupabaseClient) {
  const supabase = client ?? createClient();

  const { data: match, error: matchError } = await supabase
    .from("matches")
    .select("id, organizer_id, metadata, status, title")
    .eq("id", matchId)
    .maybeSingle();

  if (matchError) throw new Error(matchError.message);
  if (!match) throw new Error("Pertandingan tidak ditemukan.");

  const meta = metadataObject(match.metadata);
  const category = typeof meta.category === "string" ? meta.category : "mens_singles";

  const { data: participants, error: participantError } = await supabase
    .from("match_participants")
    .select("user_id, team, is_organizer, metadata")
    .eq("match_id", matchId);

  if (participantError) throw new Error(participantError.message);

  const confirmed = (participants ?? []).filter(
    (p) => p.is_organizer || metadataObject(p.metadata).status === "confirmed"
  );
  const organizerParticipant = confirmed.find((p) => p.is_organizer || p.user_id === match.organizer_id);
  const hostTeam = organizerParticipant?.team === 2 ? 2 : 1;
  const team1 = confirmed.filter((p) => (p.is_organizer || p.user_id === match.organizer_id ? hostTeam : p.team === 1 ? 1 : 2) === hostTeam);
  const team2 = confirmed.filter((p) => (p.is_organizer || p.user_id === match.organizer_id ? hostTeam : p.team === 1 ? 1 : 2) !== hostTeam);

  return { supabase, match, meta, category, team1, team2 };
}

async function getResult(matchId: string, client?: SupabaseClient): Promise<MatchResultRow | null> {
  const supabase = client ?? createClient();
  const { data } = await supabase
    .from("match_results")
    .select("*")
    .eq("match_id", matchId)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as MatchResultRow | null) ?? null;
}

/**
 * Returns the current result for a match, if any.
 */
export async function getMatchResult(matchId: string): Promise<MatchResultView | null> {
  const result = await getResult(matchId);
  return result ? toMatchResultView(result) : null;
}

/**
 * Mengubah object key foto bukti menjadi signed URL berumur pendek.
 *
 * Hanya dipanggil setelah server memastikan penonton adalah peserta,
 * penyelenggara, host, atau admin. Pengunjung biasa tidak pernah menerima
 * tautan foto.
 */
export async function hydrateMatchResultPhotos(
  result: MatchResultView | null
): Promise<MatchResultView | null> {
  if (!result) return null;

  const signed: string[] = [];
  if (result.photoProofPaths.length > 0) {
    try {
      const urls = await signMatchProofUrls(result.photoProofPaths);
      signed.push(...urls.filter((url): url is string => Boolean(url)));
    } catch (error) {
      logError("match.result.sign_photos", error, { matchId: result.matchId });
    }
  }

  return {
    ...result,
    signedPhotoUrls: [...signed, ...(result.photoUrls ?? [])],
  };
}

async function assertParticipant(matchId: string, userId: string) {
  const supabase = createClient();
  const { data } = await supabase
    .from("match_participants")
    .select("user_id")
    .eq("match_id", matchId)
    .eq("user_id", userId)
    .maybeSingle();
  if (data) return supabase;

  // Host yang tidak ikut bermain tetap boleh mengonfirmasi/menyanggah hasil
  // yang dikirim lawan (kebalikan dari aturan submit dua arah).
  const { data: match } = await supabase
    .from("matches")
    .select("organizer_id")
    .eq("id", matchId)
    .maybeSingle();
  if (match?.organizer_id === userId) return supabase;

  throw new Error("Anda bukan peserta pertandingan ini.");
}

async function assertCanSubmitResult(matchId: string, userId: string) {
  const { supabase, match, team1, team2 } = await getMatchContext(matchId);
  const participantIds = [...team1, ...team2].map((participant) => participant.user_id);

  // Both sides may submit: the host AND every confirmed opponent. Whoever
  // submits first becomes the pending result; the other side then confirms or
  // disputes it (see confirmMatchResult / disputeMatchResult).
  const allowed = match.organizer_id === userId || participantIds.includes(userId);
  if (!allowed) {
    throw new Error("Hanya Host atau lawan terkonfirmasi yang dapat mengirim hasil pertandingan ini.");
  }
  return supabase;
}

/**
 * Submits a match result. The opponent then has 24 hours (server time) to dispute it.
 * Ratings are never applied at submission time. Only the Host may submit the official result.
 */
export async function submitMatchResult(
  userId: string,
  input: SubmitMatchResultInput,
  options: { asAdmin?: boolean } = {}
): Promise<MatchResultView> {
  const asAdmin = Boolean(options.asAdmin);
  const adminClient = asAdmin ? createAdminClient() : null;
  if (asAdmin && !adminClient) {
    throw new Error("Konfigurasi server admin belum lengkap.");
  }
  const supabase = asAdmin ? adminClient! : await assertCanSubmitResult(input.matchId, userId);

  if (!Number.isInteger(input.team1Score) || !Number.isInteger(input.team2Score)) {
    throw new Error("Skor harus berupa bilangan bulat.");
  }
  if (input.team1Score < 0 || input.team2Score < 0) {
    throw new Error("Skor tidak boleh negatif.");
  }
  if (input.team1Score === input.team2Score) {
    throw new Error("Pertandingan tenis tidak boleh berakhir seri.");
  }
  if (input.winnerTeam !== 1 && input.winnerTeam !== 2) {
    throw new Error("Pemenang pertandingan tidak valid.");
  }

  const expectedWinner =
    input.team1Score > input.team2Score ? 1 : 2;
  if (input.winnerTeam !== expectedWinner) {
    throw new Error("Pemenang tidak sesuai dengan skor yang dimasukkan.");
  }

  const { match, category, team1, team2, meta } = await getMatchContext(input.matchId);
  const format = formatCategory(category);
  const playersPerTeam = format === "singles" ? 1 : 2;
  const requiredPlayers = playersPerTeam * 2;
  const confirmedPlayers = team1.length + team2.length;

  const raceTo = Math.max(1, Number((meta as any).race_to ?? 8) || 8);
  if (input.team1Score > raceTo || input.team2Score > raceTo) {
    throw new Error(`Skor tidak valid. Format pertandingan Race to ${raceTo}.`);
  }
  if (Math.max(input.team1Score, input.team2Score) !== raceTo) {
    throw new Error(`Pertandingan berakhir saat salah satu pihak mencapai ${raceTo} poin.`);
  }

  if (confirmedPlayers < requiredPlayers) {
    throw new Error(
      `Peserta belum lengkap: format ${format} membutuhkan ${requiredPlayers} pemain, baru ${confirmedPlayers} pemain yang terkonfirmasi.`
    );
  }

  if (team1.length < playersPerTeam || team2.length < playersPerTeam) {
    throw new Error(
      `Susunan tim belum lengkap: ${format} membutuhkan ${playersPerTeam} pemain per tim (Tim 1: ${team1.length} pemain, Tim 2: ${team2.length} pemain).`
    );
  }

  const proofs = (input.photoProofPaths ?? [])
    .map((path) => (typeof path === "string" ? path.trim() : ""))
    .filter((path) => path.length > 0)
    .filter(
      (path) =>
        path.startsWith(`matches/${input.matchId}/proof/${userId}/`) && !path.includes("..")
    )
    .slice(0, 3);

  const photos = (input.photoUrls ?? [])
    .map((url) => (typeof url === "string" ? url.trim() : ""))
    .filter((url) => url.length > 0);

  if (!asAdmin) {
    if (proofs.length === 0) {
      throw new Error("Foto bukti hasil pertandingan wajib diunggah sebelum mengirim hasil.");
    }
    // Object key harus menunjuk ke berkas yang benar-benar pernah diunggah ke
    // bucket privat. Tanpa pemeriksaan ini, permintaan API langsung bisa
    // mengirim path buatan tanpa foto.
    const proofsExist = await Promise.all(proofs.map((path) => matchProofObjectExists(path)));
    if (!proofsExist.every(Boolean)) {
      throw new Error("Foto bukti tidak ditemukan. Unggah ulang foto lalu kirim hasil.");
    }
  }

  const existing = await getResult(input.matchId);
  if (existing) {
    if (existing.status === "confirmed") {
      throw new Error("Hasil pertandingan ini sudah dikonfirmasi.");
    }
    if (!asAdmin && existing.submitted_by !== userId) {
      throw new Error("Hasil pertandingan sudah dikirim oleh pihak lain.");
    }
    if (existing.status === "under_review") {
      throw new Error("Hasil sedang ditinjau dan tidak dapat diubah.");
    }

    const now = new Date();
    const deadline = disputeDeadlineFrom(now)!;
    const nextMetadata = {
      ...metadataObject(existing.metadata),
      dispute_deadline: deadline.toISOString(),
      photo_urls: photos,
      photo_proofs: proofs,
    };

    const { data, error } = await supabase
      .from("match_results")
      .update({
        team1_score: input.team1Score,
        team2_score: input.team2Score,
        winner_team: input.winnerTeam,
        status: asAdmin ? "confirmed" : "pending",
        submitted_at: now.toISOString(),
        confirmed_at: asAdmin ? now.toISOString() : null,
        disputed_at: null,
        metadata: nextMetadata,
      })
      .eq("id", existing.id)
      .select("*")
      .single();

    if (error) throw new Error(error.message);

  // Only organizers may update matches under RLS, so a non-organizer submitter
  // needs the admin client to record the match as in progress.
  const admin = createAdminClient();
  const { error: statusError } = await (admin ?? supabase)
    .from("matches")
    .update({
      status: "pending",
      result_submitted_at: now.toISOString(),
      confirm_deadline: deadline.toISOString(),
      metadata: { ...meta, status_actor: userId },
    })
    .eq("id", input.matchId);

  if (statusError) {
    logError("result.status", statusError, { matchId: input.matchId });
  }

  if (asAdmin) {
    await applyVerifiedMatchRatings(input.matchId, supabase);
  } else {
    await notifyOpponentsResultSubmitted(
      input.matchId,
      match.title,
      userId,
      [...team1, ...team2].map((participant) => participant.user_id)
    );
  }

  return toMatchResultView(data as MatchResultRow);
  }

  const now = new Date();
  const deadline = disputeDeadlineFrom(now)!;

  const { data, error } = await supabase
    .from("match_results")
    .insert({
      match_id: input.matchId,
      team1_score: input.team1Score,
      team2_score: input.team2Score,
      winner_team: input.winnerTeam,
      submitted_by: userId,
      status: asAdmin ? "confirmed" : "pending",
      submitted_at: now.toISOString(),
      confirmed_at: asAdmin ? now.toISOString() : null,
      metadata: {
        dispute_deadline: deadline.toISOString(),
        photo_urls: photos,
        photo_proofs: proofs,
      },
    })
    .select("*")
    .single();

  if (error) throw new Error(error.message);

  // Only organizers may update matches under RLS, so a non-organizer submitter
  // needs the admin client to record the match as in progress.
  const admin = createAdminClient();
  const { error: statusError } = await (admin ?? supabase)
    .from("matches")
    .update({
      status: "pending",
      result_submitted_at: now.toISOString(),
      confirm_deadline: deadline.toISOString(),
      metadata: { ...meta, status_actor: userId },
    })
    .eq("id", input.matchId);

  if (statusError) {
    logError("result.status", statusError, { matchId: input.matchId });
  }

  if (asAdmin) {
    await applyVerifiedMatchRatings(input.matchId, supabase);
  } else {
    await notifyOpponentsResultSubmitted(
      input.matchId,
      match.title,
      userId,
      [...team1, ...team2].map((participant) => participant.user_id)
    );
  }

  return toMatchResultView(data as MatchResultRow);
}

/**
 * Notifikasi best-effort ke pihak yang tidak mengirim hasil. Kegagalan
 * notifikasi tidak boleh menggagalkan pengiriman hasil.
 */
async function notifyOpponentsResultSubmitted(
  matchId: string,
  title: string | null,
  submitterId: string,
  participantIds: string[]
): Promise<void> {
  const others = Array.from(new Set(participantIds.filter((id) => id && id !== submitterId)));
  if (others.length === 0) return;
  try {
    await notifyResultSubmitted(others, matchId, title ?? "Pertandingan");
  } catch (error) {
    logError("result.submit.notify", error, { matchId });
  }

  // WhatsApp memakai outbox yang sama (opt-out + batas harian dihormati).
  try {
    await notifyResultSubmittedViaWhatsapp({
      recipientIds: others,
      matchId,
      matchTitle: title ?? "Pertandingan",
    });
  } catch (error) {
    logError("result.submit.notify.whatsapp", error, { matchId });
  }
}

/**
 * Confirms a pending result. Only the opponent (a participant who did not submit) may confirm.
 * Ratings are applied exactly once, after confirmation.
 */
export async function confirmMatchResult(
  userId: string,
  matchId: string
): Promise<ApplyRatingResponse> {
  const supabase = await assertParticipant(matchId, userId);

  const { error } = await supabase.rpc("confirm_match_result", {
    p_match_id: matchId,
  });
  if (error) throw new Error(error.message);

  const applied = await applyVerifiedMatchRatings(matchId);

  // Beri tahu seluruh peserta bahwa hasil sudah final.
  try {
    const { team1, team2, match } = await getMatchContext(matchId);
    const participantIds = [...team1, ...team2].map((p) => p.user_id);
    await notifyResultConfirmed(participantIds, matchId, match.title ?? "Pertandingan");
  } catch (notifyError) {
    logError("result.confirm.notify", notifyError, { matchId });
  }

  return applied;
}

/**
 * Disputes a pending result, moving it to Under Review. No rating changes are applied.
 */
export async function disputeMatchResult(
  userId: string,
  matchId: string,
  reason: string
): Promise<MatchResultView> {
  const supabase = await assertParticipant(matchId, userId);
  const trimmed = reason.trim();
  if (!trimmed) {
    throw new Error("Alasan sanggahan wajib diisi.");
  }

  const { error } = await supabase.rpc("raise_match_dispute", {
    p_match_id: matchId,
    p_reason: trimmed,
  });
  if (error) throw new Error(error.message);

  try {
    const { match } = await getMatchContext(matchId);
    if (match.organizer_id && match.organizer_id !== userId) {
      await notifyResultDisputed(
        match.organizer_id,
        matchId,
        match.title ?? "Pertandingan",
        trimmed
      );
    }
  } catch (notifyError) {
    logError("result.dispute.notify", notifyError, { matchId });
  }

  const updated = await getResult(matchId);
  if (!updated) throw new Error("Belum ada hasil pertandingan yang dikirim.");
  return toMatchResultView(updated);
}

/**
 * Auto-confirms pending results once the 24-hour server-side window has elapsed.
 * Runs the same idempotent batch as the scheduled job; safe to call on view.
 */
export async function syncMatchResultStatus(matchId: string): Promise<void> {
  const result = await getResult(matchId);
  if (!result || result.status !== "pending") return;

  const meta = metadataObject(result.metadata);
  const deadline =
    typeof meta.dispute_deadline === "string"
      ? meta.dispute_deadline
      : disputeDeadlineFrom(result.submitted_at);
  if (isDisputeWindowOpen(deadline, new Date())) return;

  await autoConfirmDueMatches(50);
}

export interface AutoConfirmSummary {
  confirmed: number;
  failed: number;
  matchIds: string[];
}

/**
 * Scheduled-job entry point. Uses the service-role client so it works with
 * nobody logged in. The RPC transitions are atomic and idempotent; ratings are
 * applied exactly once per match (rating_history guard).
 */
export async function autoConfirmDueMatches(limit = 100): Promise<AutoConfirmSummary> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Konfigurasi server admin belum lengkap.");

  const { data, error } = await admin.rpc("auto_confirm_due_matches", { p_limit: limit });
  if (error) throw new Error(error.message);

  const matchIds = ((data ?? []) as string[]).filter((id): id is string => typeof id === "string");
  let failed = 0;
  for (const id of matchIds) {
    try {
      await applyVerifiedMatchRatings(id, admin);
    } catch (err) {
      failed += 1;
      logError("rating.auto_confirm", err, { matchId: id });
    }
  }

  // Repair: a previous run may have confirmed the status but failed to persist
  // the rating. Re-applying is idempotent because rating_history is checked.
  const { data: confirmedResults } = await admin
    .from("match_results")
    .select("match_id, is_walkover, metadata")
    .eq("status", "confirmed")
    .order("confirmed_at", { ascending: false })
    .limit(limit);

  const repairIds = Array.from(
    new Set(
      (confirmedResults ?? [])
        .filter((row) => {
          if (row.is_walkover === true) return false;
          if (metadataObject(row.metadata).is_walkover === true) return false;
          // Setiap pertandingan yang terkonfirmasi dihitung ke MPR.
          return true;
        })
        .map((row) => row.match_id as string)
        .filter((id): id is string => typeof id === "string" && !matchIds.includes(id))
    )
  );

  if (repairIds.length > 0) {
    const { data: historyRows } = await admin
      .from("rating_history")
      .select("match_id")
      .in("match_id", repairIds)
      .is("reversed_at", null);
    const rated = new Set((historyRows ?? []).map((row) => row.match_id as string));
    for (const id of repairIds.filter((matchId) => !rated.has(matchId))) {
      try {
        await applyVerifiedMatchRatings(id, admin);
      } catch (err) {
        failed += 1;
        logError("rating.repair", err, { matchId: id });
      }
    }
  }

  return { confirmed: matchIds.length, failed, matchIds };
}

/**
 * Host/Admin resolves an open dispute. Server-side RPC enforces permissions and
 * the CONFIRMED/REJECTED transition; ratings are recalculated only on CONFIRMED.
 */
export async function resolveMatchDispute(
  matchId: string,
  resolution: "confirmed" | "rejected",
  reason: string
): Promise<ApplyRatingResponse | MatchResultView | null> {
  const supabase = createClient();
  const trimmed = reason.trim();
  if (resolution === "rejected" && !trimmed) {
    throw new Error("Alasan penolakan wajib diisi.");
  }

  const { error } = await supabase.rpc("resolve_match_dispute", {
    p_match_id: matchId,
    p_resolution: resolution,
    p_reason: trimmed || null,
  });
  if (error) throw new Error(error.message);

  if (resolution === "confirmed") {
    return applyVerifiedMatchRatings(matchId);
  }
  return getMatchResult(matchId);
}

export interface MatchRatingChangeRow {
  userId: string;
  oldRating: number;
  newRating: number;
  delta: number;
  matchResult: "win" | "loss" | "draw";
  reversed: boolean;
}

/**
 * Perubahan MPR per pemain untuk satu pertandingan.
 *
 * Memakai service role karena RLS rating_history hanya membuka baris milik
 * sendiri; detail pertandingan perlu menampilkan delta semua pemain.
 */
export async function getMatchRatingChanges(matchId: string): Promise<MatchRatingChangeRow[]> {
  const reader = createAdminClient() ?? createClient();
  const { data, error } = await reader
    .from("rating_history")
    .select("user_id, old_rating, new_rating, match_result, reversed_at, created_at")
    .eq("match_id", matchId)
    .order("created_at", { ascending: true });

  if (error) {
    logError("match.rating_changes", error, { matchId });
    return [];
  }

  return ((data ?? []) as {
    user_id: string;
    old_rating: number | null;
    new_rating: number | null;
    match_result: string | null;
    reversed_at: string | null;
  }[]).map((row) => {
    const oldRating = Number(row.old_rating ?? 0);
    const newRating = Number(row.new_rating ?? 0);
    return {
      userId: row.user_id,
      oldRating,
      newRating,
      delta: Math.round(newRating - oldRating),
      matchResult:
        row.match_result === "win" || row.match_result === "loss" ? row.match_result : "draw",
      reversed: Boolean(row.reversed_at),
    };
  });
}

export type AdminMatchAction = "confirm" | "void" | "change_winner";

export interface AdminResolveInput {
  action: AdminMatchAction;
  winnerTeam?: 1 | 2 | null;
  team1Score?: number | null;
  team2Score?: number | null;
  reason?: string | null;
}

/**
 * Keputusan admin atas hasil pertandingan: konfirmasi, void (batalkan +
 * kembalikan rating), atau ganti pemenang (rating lama dibalik lalu dihitung
 * ulang). Semua transisi status dan pembalikan rating terjadi di database.
 */
export async function adminResolveMatch(
  matchId: string,
  adminUserId: string,
  input: AdminResolveInput
): Promise<{ success: boolean; message: string; rating: ApplyRatingResponse | null }> {
  const supabase = createClient();

  if (input.action === "change_winner") {
    if (input.winnerTeam !== 1 && input.winnerTeam !== 2) {
      throw new Error("Pilih pemenang baru (Tim 1 atau Tim 2).");
    }
    if (
      !Number.isInteger(input.team1Score) ||
      !Number.isInteger(input.team2Score) ||
      Number(input.team1Score) < 0 ||
      Number(input.team2Score) < 0
    ) {
      throw new Error("Skor baru wajib diisi untuk mengganti pemenang.");
    }
    if (input.team1Score === input.team2Score) {
      throw new Error("Skor pertandingan tenis tidak boleh seri.");
    }
    const expectedWinner = Number(input.team1Score) > Number(input.team2Score) ? 1 : 2;
    if (expectedWinner !== input.winnerTeam) {
      throw new Error("Pemenang baru tidak sesuai dengan skor yang diisi.");
    }
  }

  const { error } = await supabase.rpc("admin_resolve_match", {
    p_match_id: matchId,
    p_action: input.action,
    p_winner_team: input.action === "change_winner" ? input.winnerTeam : null,
    p_team1_score: input.action === "change_winner" ? input.team1Score : null,
    p_team2_score: input.action === "change_winner" ? input.team2Score : null,
    p_reason: input.reason ?? null,
  });

  if (error) throw new Error(error.message);

  const adminClient = createAdminClient();
  let rating: ApplyRatingResponse | null = null;
  if (input.action === "confirm" || input.action === "change_winner") {
    rating = await applyVerifiedMatchRatings(matchId, adminClient ?? undefined);
  }

  try {
    // Admin bukan peserta/penyelenggara, sedangkan tantangan bersifat privat
    // (RLS `matches are publicly readable` tidak mencakup admin). Notifikasi
    // best-effort ini butuh baris pertandingan, jadi baca lewat service role.
    const { team1, team2, match } = await getMatchContext(matchId, adminClient ?? undefined);
    const participantIds = [...team1, ...team2].map((participant) => participant.user_id);
    await notifyResultResolved(
      participantIds,
      matchId,
      match.title ?? "Pertandingan",
      input.action
    );
  } catch (notifyError) {
    logError("admin.resolve.notify", notifyError, { matchId, adminUserId });
  }

  const message =
    input.action === "void"
      ? "Pertandingan dibatalkan dan rating dikembalikan."
      : input.action === "change_winner"
      ? "Pemenang diubah dan rating dihitung ulang."
      : "Hasil pertandingan dikonfirmasi.";

  return { success: true, message, rating };
}

/**
 * Applies rating changes for a confirmed match. Must only be called after confirmation.
 */
export async function applyVerifiedMatchRatings(
  matchId: string,
  client?: SupabaseClient
): Promise<ApplyRatingResponse> {
  const supabase = client ?? createClient();

  const { supabase: _s, match, meta, category, team1, team2 } = await getMatchContext(matchId, supabase);

  if (match.status === "cancelled") {
    throw new Error("Pertandingan yang dibatalkan tidak memengaruhi rating.");
  }

  const result = await getResult(matchId, supabase);
  if (!result || result.status !== "confirmed") {
    throw new Error(
      "Integritas Rating: hanya pertandingan dengan status 'confirmed' yang dapat mengubah MPR."
    );
  }

  // Setiap pertandingan yang sudah terkonfirmasi dihitung ke MPR, baik dibuat
  // host maupun pemain biasa (tidak ada lagi ranked/unranked).

  // MPR only uses real win/loss results. Walkovers never change rating.
  if (result.is_walkover === true || metadataObject(result.metadata).is_walkover === true) {
    return {
      success: true,
      message: "Walkover (WO) tidak mengubah rating MPR.",
      isDuplicate: true,
      results: [],
    };
  }

  const { data: existingHistory } = await supabase
    .from("rating_history")
    .select("id")
    .eq("match_id", matchId)
    .is("reversed_at", null)
    .limit(1);

  if (existingHistory && existingHistory.length > 0) {
    return {
      success: true,
      message: "Pertandingan ini telah diproses sebelumnya. Perubahan rating tidak diduplikasi.",
      isDuplicate: true,
      results: [],
    };
  }

  const format = formatCategory(category);
  const requiredPlayers = format === "singles" ? 1 : 2;
  if (team1.length < requiredPlayers || team2.length < requiredPlayers) {
    throw new Error("Peserta pertandingan belum lengkap.");
  }

  const userIds = [...team1, ...team2].map((p) => p.user_id);
  const { data: ratingRows } = await supabase
    .from("player_ratings")
    .select("user_id, current_rating, matches_played, wins, losses, draws, peak_rating")
    .in("user_id", userIds);

  const ratingMap = new Map(
    (ratingRows ?? []).map((r) => [
      r.user_id,
      {
        currentRating: Number(r.current_rating ?? MPR_DEFAULT_RATING),
        matchesPlayed: Number(r.matches_played ?? 0),
        wins: Number(r.wins ?? 0),
        losses: Number(r.losses ?? 0),
        draws: Number(r.draws ?? 0),
        peakRating: Number(r.peak_rating ?? r.current_rating ?? MPR_DEFAULT_RATING),
      },
    ])
  );

  // A player who never completed onboarding may not have a player_ratings row
  // yet; the RPC refuses to record history without one.
  const missingRatings = userIds.filter((id) => !ratingMap.has(id));
  if (missingRatings.length > 0) {
    const admin = createAdminClient();
    const { error: seedError } = await (admin ?? supabase)
      .from("player_ratings")
      .insert(
        missingRatings.map((id) => ({
          user_id: id,
          current_rating: MPR_DEFAULT_RATING,
          peak_rating: MPR_DEFAULT_RATING,
        }))
      );

    if (seedError) {
      logError("rating.seed", seedError, { matchId, missingRatings });
    }

    missingRatings.forEach((id) => {
      ratingMap.set(id, {
        currentRating: MPR_DEFAULT_RATING,
        matchesPlayed: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        peakRating: MPR_DEFAULT_RATING,
      });
    });
  }

  const toState = (p: { user_id: string }): PlayerRatingState => {
    const r = ratingMap.get(p.user_id);
    return {
      userId: p.user_id,
      currentRating: r?.currentRating ?? MPR_DEFAULT_RATING,
      matchesPlayed: r?.matchesPlayed ?? 0,
    };
  };

  const winnerTeam = result.winner_team === 2 ? 2 : 1;
  const resultsToPersist: {
    result: RatingChangeResult;
    opponentId: string | null;
    opponentRating: number;
    matchOutcome: "win" | "loss" | "draw";
  }[] = [];

  if (format === "singles") {
    const calc = calculateSinglesMatchRating(
      toState(team1[0]),
      toState(team2[0]),
      winnerTeam === 1 ? "A" : "B"
    );

    resultsToPersist.push({
      result: calc.playerA,
      opponentId: team2[0].user_id,
      opponentRating: toState(team2[0]).currentRating,
      matchOutcome: winnerTeam === 1 ? "win" : "loss",
    });
    resultsToPersist.push({
      result: calc.playerB,
      opponentId: team1[0].user_id,
      opponentRating: toState(team1[0]).currentRating,
      matchOutcome: winnerTeam === 2 ? "win" : "loss",
    });
  } else {
    const team1Players: [PlayerRatingState, PlayerRatingState] = [
      toState(team1[0]),
      toState(team1[1]),
    ];
    const team2Players: [PlayerRatingState, PlayerRatingState] = [
      toState(team2[0]),
      toState(team2[1]),
    ];

    const calc = calculateDoublesMatchRating(
      team1Players,
      team2Players,
      winnerTeam
    );

    calc.team1Results.forEach((r) => {
      resultsToPersist.push({
        result: r,
        opponentId: null,
        opponentRating: calc.team2Avg,
        matchOutcome: winnerTeam === 1 ? "win" : "loss",
      });
    });
    calc.team2Results.forEach((r) => {
      resultsToPersist.push({
        result: r,
        opponentId: null,
        opponentRating: calc.team1Avg,
        matchOutcome: winnerTeam === 2 ? "win" : "loss",
      });
    });
  }

  const ratingChanges = resultsToPersist.map((item) => {
    const current = ratingMap.get(item.result.userId);
    const oldRating = current?.currentRating ?? item.result.oldRating;
    const newRating = item.result.newRating;
    const matchesPlayed = (current?.matchesPlayed ?? 0) + 1;
    const wins = (current?.wins ?? 0) + (item.matchOutcome === "win" ? 1 : 0);
    const losses = (current?.losses ?? 0) + (item.matchOutcome === "loss" ? 1 : 0);
    const draws = (current?.draws ?? 0) + (item.matchOutcome === "draw" ? 1 : 0);
    const peakRating = Math.max(current?.peakRating ?? newRating, newRating);

    return {
      user_id: item.result.userId,
      old_rating: oldRating,
      new_rating: newRating,
      change_reason: truncateReason(item.result.changeReason),
      match_result: item.matchOutcome,
      opponent_id: item.opponentId,
      opponent_rating: item.opponentRating,
      matches_played: matchesPlayed,
      wins,
      losses,
      draws,
      peak_rating: peakRating,
    };
  });

  // Terapkan SEMUA perubahan rating satu pertandingan dalam satu transaksi
  // database. Bila migrasi batch belum diterapkan, jatuh kembali ke RPC
  // per-pemain agar hasil tidak hilang.
  const { error: batchError } = await supabase.rpc("apply_match_rating_changes", {
    p_match_id: matchId,
    p_changes: ratingChanges,
  });

  if (batchError) {
    logError("rating.batch_rpc", batchError, { matchId, code: batchError.code });

    for (const change of ratingChanges) {
      const { error: rpcError } = await supabase.rpc("apply_match_rating_change", {
        p_user_id: change.user_id,
        p_match_id: matchId,
        p_old_rating: change.old_rating,
        p_new_rating: change.new_rating,
        p_rating_change: Math.round(change.new_rating - change.old_rating),
        p_change_reason: change.change_reason,
        p_match_result: change.match_result,
        p_opponent_id: change.opponent_id,
        p_opponent_rating: change.opponent_rating,
        p_matches_played: change.matches_played,
        p_wins: change.wins,
        p_losses: change.losses,
        p_draws: change.draws,
        p_peak_rating: change.peak_rating,
      });

      if (rpcError) {
        // The RPC is created by the match workflow migration. Until it is applied,
        // persist directly so the result is not lost; RLS may still block the update.
        logError("rating.rpc", rpcError, {
          matchId,
          userId: change.user_id,
          code: rpcError.code,
        });
        const { error: historyError } = await supabase.from("rating_history").insert({
          user_id: change.user_id,
          match_id: matchId,
          old_rating: change.old_rating,
          new_rating: change.new_rating,
          change_reason: change.change_reason,
          match_result: change.match_result,
          opponent_id: change.opponent_id,
          opponent_rating: change.opponent_rating,
          algorithm_version: 2,
        });

        if (historyError) {
          throw new Error(
            `Rating tidak dapat disimpan (${rpcError.message || rpcError.code}): ${historyError.message}. Terapkan migrasi match workflow terlebih dahulu.`
          );
        }

        const { error: updateError } = await supabase
          .from("player_ratings")
          .update({
            current_rating: change.new_rating,
            peak_rating: change.peak_rating,
            matches_played: change.matches_played,
            wins: change.wins,
            losses: change.losses,
            draws: change.draws,
            last_match_at: new Date().toISOString(),
            last_rating_change_at: new Date().toISOString(),
          })
          .eq("user_id", change.user_id);

        if (updateError) {
          throw new Error(
            `Rating tidak dapat diperbarui: ${updateError.message}. Terapkan migrasi match workflow terlebih dahulu.`
          );
        }
      }
    }
  }

  // The confirming player is often not the organizer, and only organizers may
  // update matches under RLS, so the confirmation is written with the admin client.
  const admin = createAdminClient();
  const { error: completeError } = await (admin ?? supabase)
    .from("matches")
    .update({
      status: "confirmed",
      result_confirmed_at: new Date().toISOString(),
    })
    .eq("id", matchId);

  if (completeError) {
    logError("rating.complete", completeError, { matchId });
    throw new Error(`Rating tersimpan, tetapi status pertandingan gagal diperbarui: ${completeError.message}.`);
  }

  return {
    success: true,
    message: "MPR berhasil diperbarui dan dicatat dalam histori pertandingan.",
    isDuplicate: false,
    results: resultsToPersist.map((r) => ({
      userId: r.result.userId,
      oldRating: r.result.oldRating,
      newRating: r.result.newRating,
      delta: r.result.ratingDelta,
    })),
  };
}