import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import { SITE_URL } from "@/lib/site-config";
import {
  INVITE_RATING_RANGE,
  MAX_INVITES_PER_SEND,
  MPR_MAX,
  MPR_MIN,
  buildMatchInvitationMessage,
  maskWhatsappNumber,
  normalizeWhatsappNumber,
  whatsappChatUrl,
} from "@/lib/notifications/whatsapp-core.mjs";
import {
  enqueueWhatsappMessage,
  getCreatorRemainingQuota,
  getWhatsappRecipient,
} from "@/lib/notifications/whatsapp-outbox";
import { getWhatsappProviderKind } from "@/lib/notifications/whatsapp-sender";
import { createNotification } from "@/lib/notifications/notification-service";
import { requestJoinOpenMatch } from "@/lib/services/match-service";
import { matchesGender } from "@/lib/matches/host-match-core.mjs";

/**
 * Undangan pemain berdasarkan rating target (target +/- 100), atau langsung
 * berdasarkan rentang MPR min–maks yang diisi host saat membuat pertandingan.
 *
 * Hanya pembuat pertandingan (organizer) yang boleh mengundang. Data pemain
 * lain dibaca lewat service role karena `users.phone`/`wa_opt_out` tidak
 * terbuka untuk sesi biasa. Nomor lengkap tidak pernah dikembalikan ke UI.
 */

export type InvitationStatus =
  | "queued"
  | "sent"
  | "failed"
  | "accepted"
  | "declined"
  | "expired";

export interface InviteCandidate {
  userId: string;
  displayName: string;
  rating: number;
}

export interface InviteSkipped {
  noPhone: number;
  optOut: number;
  alreadyInvited: number;
  alreadyParticipant: number;
}

export interface InvitePreview {
  targetRating: number;
  minRating: number;
  maxRating: number;
  total: number;
  candidates: InviteCandidate[];
  skipped: InviteSkipped;
  communityOnly: boolean;
}

export interface InvitationView {
  id: string;
  userId: string;
  displayName: string;
  rating: number | null;
  status: InvitationStatus;
  maskedPhone: string | null;
  queuedAt: string;
  sentAt: string | null;
  respondedAt: string | null;
}

export interface SendInvitationsResult {
  created: number;
  duplicates: number;
  queued: number;
  /** Undangan yang menunggu dikirim manual lewat wa.me (gateway nonaktif). */
  manual: number;
  failed: number;
  provider: "gowa" | "legacy" | "wame";
  invitations: InvitationView[];
}

interface MatchRow {
  id: string;
  organizer_id: string;
  title: string;
  match_date: string;
  start_time: string;
  status: string | null;
  max_players: number | null;
  community_id: string | null;
  metadata: unknown;
  tennis_courts: { name: string } | { name: string }[] | null;
}

function admin() {
  const client = createAdminClient();
  if (!client) throw new Error("Layanan WhatsApp belum dikonfigurasi di server.");
  return client;
}

function isUuid(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  );
}

function courtName(value: MatchRow["tennis_courts"]): string | null {
  const row = Array.isArray(value) ? value[0] : value;
  return row?.name ?? null;
}

function clampTarget(value: unknown): number {
  const rating = Math.round(Number(value));
  if (!Number.isFinite(rating) || rating < MPR_MIN || rating > MPR_MAX) {
    throw new Error("Rating target tidak valid.");
  }
  return rating;
}

async function loadMatch(matchId: string): Promise<MatchRow> {
  if (!isUuid(matchId)) throw new Error("Pertandingan tidak ditemukan.");
  const { data, error } = await admin()
    .from("matches")
    .select(
      "id, organizer_id, title, match_date, start_time, status, max_players, community_id, metadata, tennis_courts ( name )"
    )
    .eq("id", matchId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Pertandingan tidak ditemukan.");
  return data as unknown as MatchRow;
}

async function assertCreator(matchId: string, creatorId: string): Promise<MatchRow> {
  const match = await loadMatch(matchId);
  if (match.organizer_id !== creatorId) {
    throw new Error("Hanya pembuat pertandingan yang dapat mengundang pemain.");
  }
  return match;
}

async function loadDisplayNames(
  userIds: string[]
): Promise<Map<string, { name: string; rating: number | null }>> {
  const map = new Map<string, { name: string; rating: number | null }>();
  if (userIds.length === 0) return map;
  const { data, error } = await admin()
    .from("public_players")
    .select("user_id, display_name, full_name, current_rating")
    .in("user_id", userIds);
  if (error) {
    logError("invite.names", error);
    return map;
  }
  for (const row of (data ?? []) as Array<{
    user_id: string;
    display_name: string | null;
    full_name: string | null;
    current_rating: number | string | null;
  }>) {
    map.set(row.user_id, {
      name: row.display_name || row.full_name || "Pemain MATCHPOIN",
      rating: row.current_rating === null ? null : Number(row.current_rating),
    });
  }
  return map;
}

async function loadRecipientStates(
  userIds: string[]
): Promise<Map<string, { hasPhone: boolean; optOut: boolean; maskedPhone: string | null }>> {
  const map = new Map<
    string,
    { hasPhone: boolean; optOut: boolean; maskedPhone: string | null }
  >();
  if (userIds.length === 0) return map;
  const { data, error } = await admin()
    .from("users")
    .select("id, phone, wa_opt_out")
    .in("id", userIds);
  if (error) {
    logError("invite.recipients", error);
    return map;
  }
  for (const row of (data ?? []) as Array<{
    id: string;
    phone: string | null;
    wa_opt_out: boolean | null;
  }>) {
    const normalized = normalizeWhatsappNumber(row.phone ?? "");
    map.set(row.id, {
      hasPhone: Boolean(normalized),
      optOut: Boolean(row.wa_opt_out),
      maskedPhone: normalized ? maskWhatsappNumber(normalized) : null,
    });
  }
  return map;
}

async function loadExcludedUserIds(matchId: string, organizerId: string): Promise<{
  participants: Set<string>;
  invited: Set<string>;
}> {
  const [participants, invitations] = await Promise.all([
    admin()
      .from("match_participants")
      .select("user_id")
      .eq("match_id", matchId)
      .is("left_at", null),
    admin()
      .from("match_invitations")
      .select("invitee_id")
      .eq("match_id", matchId),
  ]);
  const participantSet = new Set<string>([organizerId]);
  for (const row of (participants.data ?? []) as Array<{ user_id: string }>) {
    participantSet.add(row.user_id);
  }
  const inviteeSet = new Set<string>();
  for (const row of (invitations.data ?? []) as Array<{ invitee_id: string }>) {
    inviteeSet.add(row.invitee_id);
  }
  return { participants: participantSet, invited: inviteeSet };
}

async function loadCommunityMemberIds(communityId: string): Promise<Set<string>> {
  const { data } = await admin()
    .from("community_members")
    .select("user_id")
    .eq("community_id", communityId)
    .eq("status", "approved");
  return new Set(((data ?? []) as Array<{ user_id: string }>).map((row) => row.user_id));
}

/**
 * Hitung kandidat undangan. Fungsi yang sama dipakai preview dan kirim supaya
 * daftar yang dikirim selalu identik dengan yang dipratinjau.
 */
export async function previewInvitations(input: {
  matchId: string;
  creatorId: string;
  targetRating: unknown;
  communityOnly?: boolean;
  /**
   * Phase 2 "Carikan Sparring": pakai rentang MPR pertandingan (min–max) alih-alih
   * target ± 100. Bila diisi, targetRating diabaikan untuk pencarian kandidat.
   */
  minRating?: number | null;
  maxRating?: number | null;
  gender?: string | null;
}): Promise<InvitePreview> {
  const match = await assertCreator(input.matchId, input.creatorId);
  const rangeMin =
    input.minRating === null || input.minRating === undefined
      ? null
      : Math.round(Number(input.minRating));
  const rangeMax =
    input.maxRating === null || input.maxRating === undefined
      ? null
      : Math.round(Number(input.maxRating));
  const usesRange =
    (rangeMin !== null && Number.isFinite(rangeMin)) ||
    (rangeMax !== null && Number.isFinite(rangeMax));

  const target = usesRange
    ? Math.round(((rangeMin ?? MPR_MIN) + (rangeMax ?? MPR_MAX)) / 2)
    : clampTarget(input.targetRating);
  const minRating = usesRange
    ? Math.max(MPR_MIN, Number.isFinite(rangeMin) ? (rangeMin as number) : MPR_MIN)
    : Math.max(MPR_MIN, target - INVITE_RATING_RANGE);
  const maxRating = usesRange
    ? Math.min(MPR_MAX, Number.isFinite(rangeMax) ? (rangeMax as number) : MPR_MAX)
    : target + INVITE_RATING_RANGE;
  const communityOnly = Boolean(input.communityOnly);
  const genderFilter =
    typeof input.gender === "string" && ["male", "female"].includes(input.gender)
      ? input.gender
      : null;

  if (minRating > maxRating) {
    throw new Error("Rentang MPR pertandingan tidak valid.");
  }

  if (communityOnly && !match.community_id) {
    throw new Error("Pertandingan ini tidak terhubung ke komunitas.");
  }

  const { participants, invited } = await loadExcludedUserIds(
    input.matchId,
    match.organizer_id
  );
  const communityMembers = communityOnly && match.community_id
    ? await loadCommunityMemberIds(match.community_id)
    : null;

  const { data, error } = await admin()
    .from("public_players")
    .select("user_id, display_name, full_name, gender, current_rating")
    .gte("current_rating", minRating)
    .lte("current_rating", maxRating)
    .order("current_rating", { ascending: true })
    .order("display_name", { ascending: true })
    .limit(500);
  if (error) throw error;

  const rows = ((data ?? []) as Array<{
    user_id: string;
    display_name: string | null;
    full_name: string | null;
    gender: string | null;
    current_rating: number | string | null;
  }>).filter((row) => row.current_rating !== null);

  const skipped: InviteSkipped = {
    noPhone: 0,
    optOut: 0,
    alreadyInvited: 0,
    alreadyParticipant: 0,
  };

  const eligible: Array<{ userId: string; displayName: string; rating: number }> = [];
  for (const row of rows) {
    const userId = row.user_id;
    if (participants.has(userId)) {
      skipped.alreadyParticipant += 1;
      continue;
    }
    if (invited.has(userId)) {
      skipped.alreadyInvited += 1;
      continue;
    }
    if (communityMembers && !communityMembers.has(userId)) continue;
    // "Carikan Sparring" menghormati batas gender pertandingan.
    if (genderFilter && !matchesGender(genderFilter, row.gender)) continue;
    eligible.push({
      userId,
      displayName: row.display_name || row.full_name || "Pemain MATCHPOIN",
      rating: Number(row.current_rating),
    });
  }

  const states = await loadRecipientStates(eligible.map((candidate) => candidate.userId));
  const candidates = eligible.filter((candidate) => {
    const state = states.get(candidate.userId);
    if (!state?.hasPhone) {
      skipped.noPhone += 1;
      return false;
    }
    if (state.optOut) {
      skipped.optOut += 1;
      return false;
    }
    return true;
  });

  return {
    targetRating: target,
    minRating,
    maxRating,
    total: candidates.length,
    candidates,
    skipped,
    communityOnly,
  };
}

async function toInvitationViews(
  rows: Array<{
    id: string;
    invitee_id: string;
    status: string;
    queued_at: string;
    sent_at: string | null;
    responded_at: string | null;
  }>
): Promise<InvitationView[]> {
  const ids = rows.map((row) => row.invitee_id);
  const [names, states] = await Promise.all([
    loadDisplayNames(ids),
    loadRecipientStates(ids),
  ]);
  return rows.map((row) => {
    const profile = names.get(row.invitee_id);
    const state = states.get(row.invitee_id);
    return {
      id: row.id,
      userId: row.invitee_id,
      displayName: profile?.name ?? "Pemain MATCHPOIN",
      rating: profile?.rating ?? null,
      status: row.status as InvitationStatus,
      maskedPhone: state?.maskedPhone ?? null,
      queuedAt: row.queued_at,
      sentAt: row.sent_at,
      respondedAt: row.responded_at,
    };
  });
}

/** Daftar undangan + status untuk halaman pertandingan (khusus pembuat). */
export async function listMatchInvitations(
  matchId: string,
  creatorId: string
): Promise<InvitationView[]> {
  await assertCreator(matchId, creatorId);
  const { data, error } = await admin()
    .from("match_invitations")
    .select("id, invitee_id, status, queued_at, sent_at, responded_at")
    .eq("match_id", matchId)
    .order("queued_at", { ascending: false });
  if (error) throw error;
  return toInvitationViews(
    (data ?? []) as Array<{
      id: string;
      invitee_id: string;
      status: string;
      queued_at: string;
      sent_at: string | null;
      responded_at: string | null;
    }>
  );
}

/**
 * Buat undangan + antrean WhatsApp + notifikasi dalam aplikasi.
 * Duplikat dicegah oleh unique (match_id, invitee_id) di database.
 */
export async function sendMatchInvitations(input: {
  matchId: string;
  creatorId: string;
  targetRating: unknown;
  selectedUserIds: string[];
  communityOnly?: boolean;
  minRating?: number | null;
  maxRating?: number | null;
  gender?: string | null;
}): Promise<SendInvitationsResult> {
  const match = await assertCreator(input.matchId, input.creatorId);
  if (match.status !== "open") {
    throw new Error("Undangan hanya dapat dikirim untuk pertandingan yang masih dibuka.");
  }

  const preview = await previewInvitations({
    matchId: input.matchId,
    creatorId: input.creatorId,
    targetRating: input.targetRating,
    communityOnly: input.communityOnly,
    minRating: input.minRating,
    maxRating: input.maxRating,
    gender: input.gender,
  });

  const selected = new Set(
    input.selectedUserIds.filter((id) => isUuid(id))
  );
  const targets = preview.candidates.filter((candidate) => selected.has(candidate.userId));
  if (targets.length === 0) {
    throw new Error("Tidak ada pemain yang dipilih untuk diundang.");
  }
  if (targets.length > MAX_INVITES_PER_SEND) {
    throw new Error(`Maksimum ${MAX_INVITES_PER_SEND} undangan per pengiriman.`);
  }

  const provider = getWhatsappProviderKind();

  // Tanpa gateway, undangan dikirim manual (wa.me) sehingga kuota WhatsApp
  // otomatis tidak berlaku. Bila gateway aktif, hormati batas 30/pembuat/hari.
  if (provider !== "wame") {
    const remainingQuota = await getCreatorRemainingQuota(input.creatorId);
    if (remainingQuota <= 0) {
      throw new Error("Batas pengiriman WhatsApp harian Anda sudah tercapai.");
    }
    if (targets.length > remainingQuota) {
      throw new Error(
        `Sisa kuota WhatsApp hari ini ${remainingQuota} pesan. Kurangi pilihan pemain.`
      );
    }
  }

  const creatorNames = await loadDisplayNames([input.creatorId]);
  const inviterName = creatorNames.get(input.creatorId)?.name ?? "Seorang pemain";

  let created = 0;
  let duplicates = 0;
  let queued = 0;
  let manual = 0;
  let failed = 0;

  for (const candidate of targets) {
    const now = new Date();
    const { data: invitation, error: insertError } = await admin()
      .from("match_invitations")
      .insert({
        match_id: input.matchId,
        inviter_id: input.creatorId,
        invitee_id: candidate.userId,
        status: "queued",
        target_rating: preview.targetRating,
        queued_at: now.toISOString(),
        // Kolom legacy `expires_at` NOT NULL tanpa default; beri batas 7 hari.
        expires_at: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString(),
      })
      .select("id")
      .single();

    if (insertError || !invitation) {
      if (insertError?.code === "23505") {
        duplicates += 1;
        continue;
      }
      logError("invite.insert", insertError, {
        matchId: input.matchId,
        invitedUserId: candidate.userId,
      });
      failed += 1;
      continue;
    }

    created += 1;
    const invitationId = (invitation as { id: string }).id;

    const message = buildMatchInvitationMessage({
      inviterName,
      matchTitle: match.title,
      matchDate: match.match_date,
      startTime: match.start_time,
      courtName: courtName(match.tennis_courts),
      appUrl: SITE_URL,
      invitationId,
    });

    // Tanpa gateway aktif tidak ada antrean: undangan tetap berstatus
    // `queued` dan dikirim manual lewat tautan wa.me di UI.
    if (provider === "wame") {
      manual += 1;
    } else {
      const enqueued = await enqueueWhatsappMessage({
        userId: candidate.userId,
        type: "match_invitation",
        body: message,
        createdBy: input.creatorId,
        relatedType: "match_invitation",
        relatedId: invitationId,
      });

      if (enqueued.queued) {
        queued += 1;
      } else {
        failed += 1;
        await admin()
          .from("match_invitations")
          .update({ status: "failed" })
          .eq("id", invitationId);
      }
    }

    // Inbox dalam aplikasi selalu dibuat, terlepas dari WhatsApp.
    try {
      await createNotification(candidate.userId, {
        type: "match_invitation",
        title: "Undangan Pertandingan",
        message: `${inviterName} mengundang Anda ke "${match.title}".`,
        data: { matchId: input.matchId, invitationId },
        referenceId: invitationId,
      });
    } catch (notifyError) {
      logError("invite.notify", notifyError, {
        matchId: input.matchId,
        invitedUserId: candidate.userId,
      });
    }
  }

  return {
    created,
    duplicates,
    queued,
    manual,
    failed,
    provider,
    invitations: await listMatchInvitations(input.matchId, input.creatorId),
  };
}

export interface AutoInviteResult extends SendInvitationsResult {
  /** Jumlah kandidat yang lolos filter rentang MPR sebelum batas per pengiriman. */
  candidates: number;
}

/**
 * Undangan 1 klik ("Undang Lawan" otomatis): undang semua pemain yang MPR-nya
 * berada dalam rentang yang diisi host saat membuat pertandingan
 * (metadata `min_rating`–`max_rating`, plus batas gender bila ada). Pemain
 * yang sudah menjadi peserta, sudah diundang, tanpa nomor WhatsApp, atau
 * opt-out dilewati oleh preview yang sama dengan alur undangan manual.
 */
export async function sendAutoMatchInvitations(input: {
  matchId: string;
  creatorId: string;
  /** Override rentang MPR dari form; diabaikan bila tidak valid. */
  minRating?: number | null;
  maxRating?: number | null;
}): Promise<AutoInviteResult> {
  const match = await assertCreator(input.matchId, input.creatorId);
  if (match.status !== "open") {
    throw new Error("Undangan hanya dapat dikirim untuk pertandingan yang masih dibuka.");
  }

  const meta = (match.metadata ?? {}) as Record<string, unknown>;
  const overrideMin =
    input.minRating === null || input.minRating === undefined
      ? null
      : Math.round(Number(input.minRating));
  const overrideMax =
    input.maxRating === null || input.maxRating === undefined
      ? null
      : Math.round(Number(input.maxRating));
  const hasOverride =
    overrideMin !== null &&
    overrideMax !== null &&
    Number.isFinite(overrideMin) &&
    Number.isFinite(overrideMax) &&
    overrideMin <= overrideMax;
  const minRating = hasOverride
    ? Math.max(MPR_MIN, Math.min(MPR_MAX, overrideMin as number))
    : Number.isFinite(Number(meta.min_rating))
      ? Math.max(MPR_MIN, Math.round(Number(meta.min_rating)))
      : MPR_MIN;
  const maxRating = hasOverride
    ? Math.min(MPR_MAX, Math.max(MPR_MIN, overrideMax as number))
    : Number.isFinite(Number(meta.max_rating))
      ? Math.min(MPR_MAX, Math.round(Number(meta.max_rating)))
      : MPR_MAX;
  const gender =
    typeof meta.gender === "string" && ["male", "female"].includes(meta.gender)
      ? meta.gender
      : null;
  const targetRating = Math.round((minRating + maxRating) / 2);

  const preview = await previewInvitations({
    matchId: input.matchId,
    creatorId: input.creatorId,
    targetRating,
    minRating,
    maxRating,
    gender,
  });

  if (preview.candidates.length === 0) {
    return {
      candidates: 0,
      created: 0,
      duplicates: 0,
      queued: 0,
      manual: 0,
      failed: 0,
      provider: getWhatsappProviderKind(),
      invitations: [],
    };
  }

  const selected = preview.candidates
    .slice(0, MAX_INVITES_PER_SEND)
    .map((candidate) => candidate.userId);

  const result = await sendMatchInvitations({
    matchId: input.matchId,
    creatorId: input.creatorId,
    targetRating,
    selectedUserIds: selected,
    minRating,
    maxRating,
    gender,
  });
  return { ...result, candidates: preview.candidates.length };
}

export interface RespondResult {
  status: InvitationStatus;
  message: string;
  alreadyResponded?: boolean;
}

/**
 * Terima/tolak undangan. Hanya pemain yang diundang. Menerima memakai alur
 * join yang sudah ada (menghormati kapasitas dan status pertandingan).
 */
export async function respondToMatchInvitation(input: {
  invitationId: string;
  userId: string;
  action: "accept" | "decline";
}): Promise<RespondResult> {
  if (!isUuid(input.invitationId)) throw new Error("Undangan tidak ditemukan.");

  const { data, error } = await admin()
    .from("match_invitations")
    .select("id, match_id, invitee_id, status, expires_at")
    .eq("id", input.invitationId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Undangan tidak ditemukan.");

  const invitation = data as {
    id: string;
    match_id: string;
    invitee_id: string;
    status: InvitationStatus;
    expires_at: string | null;
  };
  if (invitation.invitee_id !== input.userId) {
    throw new Error("Anda tidak berhak menanggapi undangan ini.");
  }

  // Idempoten: menanggapi dua kali tidak mengubah apa pun.
  if (invitation.status === "accepted" || invitation.status === "declined") {
    return {
      status: invitation.status,
      message:
        invitation.status === "accepted"
          ? "Undangan sudah Anda terima."
          : "Undangan sudah Anda tolak.",
      alreadyResponded: true,
    };
  }

  // Undangan yang sudah lewat batas waktu tidak bisa diterima.
  if (invitation.expires_at && new Date(invitation.expires_at).getTime() <= Date.now()) {
    await admin()
      .from("match_invitations")
      .update({ status: "expired", responded_at: new Date().toISOString() })
      .eq("id", invitation.id);
    throw new Error("Undangan ini sudah kedaluwarsa.");
  }

  const match = await loadMatch(invitation.match_id);
  if (match.status !== "open") {
    await admin()
      .from("match_invitations")
      .update({ status: "expired", responded_at: new Date().toISOString() })
      .eq("id", invitation.id);
    throw new Error("Pertandingan sudah tidak menerima peserta.");
  }

  const now = new Date().toISOString();
  if (input.action === "decline") {
    await admin()
      .from("match_invitations")
      .update({ status: "declined", responded_at: now })
      .eq("id", invitation.id);
    return { status: "declined", message: "Undangan ditolak." };
  }

  try {
    await requestJoinOpenMatch(invitation.match_id, input.userId, null);
  } catch (joinError) {
    // Kapasitas penuh / jadwal lewat / status berubah: undangan kedaluwarsa.
    await admin()
      .from("match_invitations")
      .update({ status: "expired", responded_at: now })
      .eq("id", invitation.id);
    throw joinError;
  }

  await admin()
    .from("match_invitations")
    .update({ status: "accepted", responded_at: now })
    .eq("id", invitation.id);
  return {
    status: "accepted",
    message: "Undangan diterima. Permintaan bergabung menunggu persetujuan host.",
  };
}

/** Dipakai halaman /undangan/[id] untuk memuat ringkasan undangan. */
export async function getInvitationForUser(
  invitationId: string,
  userId: string
): Promise<{
  id: string;
  status: InvitationStatus;
  matchId: string;
  matchTitle: string;
  matchDate: string;
  startTime: string;
  courtName: string | null;
  inviterName: string;
  isInvitedUser: boolean;
} | null> {
  if (!isUuid(invitationId)) return null;
  const { data } = await admin()
    .from("match_invitations")
    .select("id, match_id, inviter_id, invitee_id, status")
    .eq("id", invitationId)
    .maybeSingle();
  if (!data) return null;
  const row = data as {
    id: string;
    match_id: string;
    inviter_id: string;
    invitee_id: string;
    status: InvitationStatus;
  };
  if (row.invitee_id !== userId) return null;

  const match = await loadMatch(row.match_id);
  const names = await loadDisplayNames([row.inviter_id]);
  return {
    id: row.id,
    status: row.status,
    matchId: row.match_id,
    matchTitle: match.title,
    matchDate: match.match_date,
    startTime: match.start_time,
    courtName: courtName(match.tennis_courts),
    inviterName: names.get(row.inviter_id)?.name ?? "Seorang pemain",
    isInvitedUser: true,
  };
}

/** Jumlah undangan menunggu jawaban untuk badge/inbox. */
export async function countPendingInvitations(userId: string): Promise<number> {
  if (!isUuid(userId)) return 0;
  const { count } = await admin()
    .from("match_invitations")
    .select("id", { count: "exact", head: true })
    .eq("invitee_id", userId)
    .in("status", ["queued", "sent"]);
  return count ?? 0;
}

/**
 * Coba lagi undangan yang gagal: kembalikan ke antrean WhatsApp.
 * Hanya pembuat pertandingan, hanya untuk undangan berstatus gagal.
 */
export async function retryMatchInvitation(input: {
  matchId: string;
  creatorId: string;
  invitationId: string;
}): Promise<InvitationView[]> {
  const match = await assertCreator(input.matchId, input.creatorId);
  if (!isUuid(input.invitationId)) throw new Error("Undangan tidak ditemukan.");

  const { data, error } = await admin()
    .from("match_invitations")
    .select("id, match_id, invitee_id, status")
    .eq("id", input.invitationId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Undangan tidak ditemukan.");
  const row = data as {
    id: string;
    match_id: string;
    invitee_id: string;
    status: InvitationStatus;
  };
  if (row.match_id !== input.matchId) throw new Error("Undangan tidak ditemukan.");
  if (row.status !== "failed") throw new Error("Hanya undangan gagal yang dapat diulang.");

  const creatorNames = await loadDisplayNames([input.creatorId]);
  const inviterName = creatorNames.get(input.creatorId)?.name ?? "Seorang pemain";
  const message = buildMatchInvitationMessage({
    inviterName,
    matchTitle: match.title,
    matchDate: match.match_date,
    startTime: match.start_time,
    courtName: courtName(match.tennis_courts),
    appUrl: SITE_URL,
    invitationId: row.id,
  });

  const provider = getWhatsappProviderKind();
  if (provider !== "wame") {
    const enqueued = await enqueueWhatsappMessage({
      userId: row.invitee_id,
      type: "match_invitation",
      body: message,
      createdBy: input.creatorId,
      relatedType: "match_invitation",
      relatedId: row.id,
    });
    if (!enqueued.queued) {
      throw new Error("Undangan belum bisa diulang. Periksa nomor penerima atau batas pengiriman.");
    }
  }

  await admin()
    .from("match_invitations")
    .update({
      status: "queued",
      responded_at: null,
      queued_at: new Date().toISOString(),
      // Perpanjang masa berlaku karena undangan diulang sekarang.
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    })
    .eq("id", row.id);

  return listMatchInvitations(input.matchId, input.creatorId);
}

/**
 * Tautan wa.me untuk fallback tanpa gateway. Nomor lengkap hanya ada di
 * server; browser menerima redirect, bukan teks nomor di DOM. Undangan
 * ditandai terkirim saat tautan dibuka (dianggap host sudah menekan kirim).
 */
export async function buildInvitationWaUrl(input: {
  matchId: string;
  creatorId: string;
  invitationId: string;
}): Promise<string> {
  const match = await assertCreator(input.matchId, input.creatorId);
  if (!isUuid(input.invitationId)) throw new Error("Undangan tidak ditemukan.");

  const { data, error } = await admin()
    .from("match_invitations")
    .select("id, match_id, invitee_id")
    .eq("id", input.invitationId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("Undangan tidak ditemukan.");
  const row = data as { id: string; match_id: string; invitee_id: string };
  if (row.match_id !== input.matchId) throw new Error("Undangan tidak ditemukan.");

  const recipient = await getWhatsappRecipient(row.invitee_id);
  if (!recipient.phone) throw new Error("Penerima belum memiliki nomor WhatsApp yang sah.");

  const creatorNames = await loadDisplayNames([input.creatorId]);
  const inviterName = creatorNames.get(input.creatorId)?.name ?? "Seorang pemain";
  const message = buildMatchInvitationMessage({
    inviterName,
    matchTitle: match.title,
    matchDate: match.match_date,
    startTime: match.start_time,
    courtName: courtName(match.tennis_courts),
    appUrl: SITE_URL,
    invitationId: row.id,
  });

  await admin()
    .from("match_invitations")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", row.id)
    .in("status", ["queued", "failed"]);

  // Batalkan antrean otomatis untuk undangan ini supaya pesan tidak terkirim
  // dua kali bila gateway GOWA diaktifkan setelah pengiriman manual.
  await admin()
    .from("whatsapp_outbox")
    .delete()
    .eq("related_type", "match_invitation")
    .eq("related_id", row.id)
    .eq("status", "queued");

  return whatsappChatUrl(recipient.phone, message);
}
