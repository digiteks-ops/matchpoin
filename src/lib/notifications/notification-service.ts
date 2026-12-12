import { randomUUID } from "node:crypto";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

export type NotificationType =
  | "match_challenge"
  | "match_invitation"
  | "challenge_accepted"
  | "challenge_rejected"
  | "challenge_expired"
  | "player_joined"
  | "match_cancelled"
  | "result_submitted"
  | "result_confirmed"
  | "result_disputed"
  | "result_resolved"
  | "tournament_registration"
  | "tournament_update"
  | "community_join_request"
  | "community_join_decision"
  | "community_invite"
  | "community_invite_decision"
  | "community_host_request"
  | "community_host_decision"
  | "admin_announcement";

export interface NotificationPayload {
  type: NotificationType;
  title: string;
  message: string;
  data?: Record<string, unknown>;
  referenceId?: string;
}

let cachedBroadcastClient: ReturnType<typeof createSupabaseClient> | null = null;

function getBroadcastClient() {
  if (cachedBroadcastClient) return cachedBroadcastClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error("Supabase Realtime not configured");
  }
  cachedBroadcastClient = createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    realtime: { params: { eventsPerSecond: 50 } },
  });
  return cachedBroadcastClient;
}

function admin() {
  const client = createAdminClient();
  if (!client) throw new Error("Supabase service role is not configured.");
  return client;
}

interface NotificationRow {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  data: Record<string, unknown> | null;
  reference_id: string | null;
  is_read: boolean;
  created_at: string;
}

export async function createNotification(
  userId: string,
  payload: NotificationPayload
): Promise<string> {
  const notificationId = randomUUID();
  const { error } = await admin().from("notifications").insert({
    id: notificationId,
    user_id: userId,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    data: payload.data ?? null,
    reference_id: payload.referenceId ?? null,
    is_read: false,
  });
  if (error) throw new Error(`Gagal menyimpan notifikasi: ${error.message}`);

  await broadcastNotification(userId, {
    id: notificationId,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    data: payload.data,
    referenceId: payload.referenceId,
    createdAt: new Date().toISOString(),
    isRead: false,
  });

  return notificationId;
}

export async function createNotificationsForUsers(
  userIds: string[],
  payload: NotificationPayload
): Promise<string[]> {
  if (userIds.length === 0) return [];
  const rows = userIds.map((userId) => ({
    id: randomUUID(),
    user_id: userId,
    type: payload.type,
    title: payload.title,
    message: payload.message,
    data: payload.data ?? null,
    reference_id: payload.referenceId ?? null,
    is_read: false,
  }));

  const { error } = await admin().from("notifications").insert(rows);
  if (error) throw new Error(`Gagal menyimpan notifikasi: ${error.message}`);

  await Promise.all(
    rows.map((row) =>
      broadcastNotification(row.user_id, {
        id: row.id,
        type: row.type,
        title: row.title,
        message: row.message,
        data: payload.data,
        referenceId: payload.referenceId,
        createdAt: new Date().toISOString(),
        isRead: false,
      })
    )
  );

  return rows.map((row) => row.id);
}

async function broadcastNotification(
  userId: string,
  notification: Record<string, unknown>
): Promise<void> {
  try {
    const client = getBroadcastClient();
    const channel = client.channel(`user-notifications:${userId}`, {
      config: { broadcast: { self: true } },
    });
    await channel.send({
      type: "broadcast",
      event: "notification",
      payload: notification,
    });
    setTimeout(() => channel.unsubscribe(), 100);
  } catch (error) {
    console.error("Realtime broadcast failed:", error);
  }
}

export async function markNotificationRead(
  userId: string,
  notificationId: string
): Promise<void> {
  const { error } = await admin()
    .from("notifications")
    .update({ is_read: true })
    .eq("id", notificationId)
    .eq("user_id", userId);
  if (error) throw new Error(`Gagal menandai notifikasi: ${error.message}`);
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  const { error } = await admin()
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", userId)
    .eq("is_read", false);
  if (error) throw new Error(`Gagal menandai notifikasi: ${error.message}`);
}

export async function getUserNotifications(
  userId: string,
  limit = 50,
  offset = 0,
  unreadOnly = false
): Promise<
  Array<{
    id: string;
    type: string;
    title: string;
    message: string;
    data: Record<string, unknown> | null;
    isRead: boolean;
    createdAt: string;
    referenceId: string | null;
  }>
> {
  let query = admin()
    .from("notifications")
    .select("id, type, title, message, data, reference_id, is_read, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .range(offset, offset + Math.max(limit, 1) - 1);
  if (unreadOnly) query = query.eq("is_read", false);

  const { data, error } = await query;
  if (error) throw new Error(`Gagal memuat notifikasi: ${error.message}`);

  return ((data ?? []) as NotificationRow[]).map((row) => ({
    id: row.id,
    type: row.type,
    title: row.title,
    message: row.message,
    data: row.data ?? null,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
    referenceId: row.reference_id ?? null,
  }));
}

export async function getUnreadCount(userId: string): Promise<number> {
  const { count, error } = await admin()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_read", false);
  if (error) throw new Error(`Gagal menghitung notifikasi: ${error.message}`);
  return count ?? 0;
}

export async function notifyMatchChallenge(
  challengerId: string,
  opponentId: string,
  matchId: string,
  matchTitle: string
): Promise<void> {
  await createNotification(opponentId, {
    type: "match_challenge",
    title: "Ajakan Sparring Baru",
    message: `Anda mendapat ajakan sparring baru untuk "${matchTitle}".`,
    data: { challengerId, matchId, matchTitle },
    referenceId: matchId,
  });
}

/**
 * Ajakan sparring kedaluwarsa karena jadwalnya lewat tanpa jawaban sparring.
 * Dikirim ke pembuat ajakan sparring saat job pembersihan berjalan.
 */
export async function notifyChallengeExpired(
  organizerId: string,
  matchId: string,
  matchTitle: string
): Promise<void> {
  await createNotification(organizerId, {
    type: "challenge_expired",
    title: "Ajakan Sparring Kedaluwarsa",
    message: `Ajakan sparring "${matchTitle}" kedaluwarsa karena jadwalnya lewat tanpa jawaban sparring.`,
    data: { matchId, matchTitle },
    referenceId: matchId,
  });
}

export async function notifyChallengeResponse(
  opponentId: string,
  matchId: string,
  accepted: boolean
): Promise<void> {
  await createNotification(opponentId, {
    type: accepted ? "challenge_accepted" : "challenge_rejected",
    title: accepted ? "Ajakan Sparring Diterima" : "Ajakan Sparring Ditolak",
    message: accepted
      ? "Ajakan sparring pertandingan Anda telah diterima."
      : "Ajakan sparring pertandingan Anda ditolak.",
    data: { matchId, accepted },
    referenceId: matchId,
  });
}

export async function notifyPlayerJoined(
  organizerId: string,
  playerId: string,
  matchId: string,
  matchTitle: string
): Promise<void> {
  await createNotification(organizerId, {
    type: "player_joined",
    title: "Pemain Bergabung",
    message: `Seorang pemain bergabung ke "${matchTitle}".`,
    data: { playerId, matchId, matchTitle },
    referenceId: matchId,
  });
}

export async function notifyOpenMatchJoined(
  organizerId: string,
  playerName: string,
  matchId: string,
  matchTitle: string
): Promise<void> {
  await createNotification(organizerId, {
    type: "player_joined",
    title: "Permohonan Bergabung",
    message: `${playerName} mengajukan bergabung ke "${matchTitle}". Menunggu persetujuan Anda.`,
    data: { matchId, matchTitle, playerName },
    referenceId: matchId,
  });
}

export async function notifyMatchCancelled(
  participantIds: string[],
  matchId: string,
  matchTitle: string,
  reason: string
): Promise<void> {
  await createNotificationsForUsers(participantIds, {
    type: "match_cancelled",
    title: "Pertandingan Dibatalkan",
    message: `"${matchTitle}" dibatalkan: ${reason}`,
    data: { matchId, matchTitle, reason },
    referenceId: matchId,
  });
}

export async function notifyResultSubmitted(
  participantIds: string[],
  matchId: string,
  matchTitle: string
): Promise<void> {
  await createNotificationsForUsers(participantIds, {
    type: "result_submitted",
    title: "Hasil Pertandingan Dikirim",
    message: `Hasil "${matchTitle}" dikirim. Konfirmasi atau sanggah dalam 24 jam.`,
    data: { matchId, matchTitle },
    referenceId: matchId,
  });
}

/**
 * Notifikasi audit khusus untuk akun super admin MATCHPOIN
 * (matchpoin.id@gmail.com). Skor yang dikirim host dipisahkan dari skor yang
 * dikirim pemain (non-host) supaya tim bisa sewaktu-waktu melakukan random
 * check terhadap foto bukti yang diunggah.
 */
const RESULT_AUDIT_EMAIL = "matchpoin.id@gmail.com";

export async function notifyResultAuditAdmins(input: {
  matchId: string;
  matchTitle: string;
  score: string;
  submitterName: string;
  submittedByHost: boolean;
}): Promise<void> {
  const client = admin();

  let ids: string[] = [];
  const { data: byEmail } = await client
    .from("users")
    .select("id")
    .eq("email", RESULT_AUDIT_EMAIL)
    .limit(5);
  ids = ((byEmail ?? []) as { id: string }[]).map((row) => row.id).filter(Boolean);

  if (ids.length === 0) {
    const { data: roles } = await client
      .from("user_roles")
      .select("user_id, roles!inner(code)")
      .is("revoked_at", null)
      .eq("roles.code", "super_admin");
    ids = Array.from(
      new Set(((roles ?? []) as { user_id: string }[]).map((row) => row.user_id).filter(Boolean))
    );
  }

  if (ids.length === 0) return;

  await createNotificationsForUsers(ids, {
    type: "result_submitted",
    title: input.submittedByHost
      ? "Skor Dikirim oleh Host"
      : "Skor Dikirim oleh Pemain",
    message: `Skor "${input.matchTitle}" ${input.score} dikirim oleh ${input.submitterName} (${
      input.submittedByHost ? "Host" : "Pemain"
    }). Cek foto bukti saat random check.`,
    data: {
      matchId: input.matchId,
      score: input.score,
      submitterName: input.submitterName,
      submittedByHost: input.submittedByHost,
      audit: true,
    },
    referenceId: input.matchId,
  });
}

export async function notifyResultResolved(
  participantIds: string[],
  matchId: string,
  matchTitle: string,
  action: "confirm" | "void" | "change_winner"
): Promise<void> {
  const message =
    action === "void"
      ? `Hasil "${matchTitle}" dibatalkan Admin dan rating dikembalikan.`
      : action === "change_winner"
      ? `Pemenang "${matchTitle}" diubah oleh Admin dan rating diperbarui.`
      : `Hasil "${matchTitle}" dikonfirmasi oleh Admin.`;
  await createNotificationsForUsers(participantIds, {
    type: "result_resolved",
    title: "Keputusan Admin",
    message,
    data: { matchId, matchTitle, action },
    referenceId: matchId,
  });
}

export async function notifyResultConfirmed(
  participantIds: string[],
  matchId: string,
  matchTitle: string
): Promise<void> {
  await createNotificationsForUsers(participantIds, {
    type: "result_confirmed",
    title: "Hasil Dikonfirmasi",
    message: `Hasil pertandingan "${matchTitle}" telah dikonfirmasi.`,
    data: { matchId, matchTitle },
    referenceId: matchId,
  });
}

export async function notifyResultDisputed(
  organizerId: string,
  matchId: string,
  matchTitle: string,
  reason: string
): Promise<void> {
  await createNotification(organizerId, {
    type: "result_disputed",
    title: "Hasil Disengketakan",
    message: `Hasil pertandingan "${matchTitle}" disengketakan: ${reason}`,
    data: { matchId, matchTitle, reason },
    referenceId: matchId,
  });
}

export async function notifyCommunityJoinRequest(
  hostId: string,
  communityId: string,
  communityName: string,
  playerName: string
): Promise<void> {
  await createNotification(hostId, {
    type: "community_join_request",
    title: "Permintaan Bergabung Komunitas",
    message: `${playerName} ingin bergabung dengan "${communityName}".`,
    data: { communityId, communityName, playerName },
    referenceId: communityId,
  });
}

export async function notifyCommunityJoinDecision(
  playerId: string,
  communityId: string,
  communityName: string,
  approved: boolean
): Promise<void> {
  await createNotification(playerId, {
    type: "community_join_decision",
    title: approved ? "Permintaan Bergabung Diterima" : "Permintaan Bergabung Ditolak",
    message: approved
      ? `Anda sekarang menjadi anggota "${communityName}".`
      : `Permintaan bergabung Anda ke "${communityName}" ditolak. Anda dapat mengajukan lagi.`,
    data: { communityId, communityName, approved },
    referenceId: communityId,
  });
}

export async function notifyCommunityInvite(
  playerId: string,
  communityId: string,
  communityName: string,
  hostName: string
): Promise<void> {
  await createNotification(playerId, {
    type: "community_invite",
    title: "Undangan Bergabung Komunitas",
    message: `${hostName} mengundang Anda bergabung dengan "${communityName}".`,
    data: { communityId, communityName, hostName },
    referenceId: communityId,
  });
}

export async function notifyCommunityInviteDecision(
  hostId: string,
  communityId: string,
  communityName: string,
  playerName: string,
  accepted: boolean
): Promise<void> {
  await createNotification(hostId, {
    type: "community_invite_decision",
    title: accepted ? "Undangan Komunitas Diterima" : "Undangan Komunitas Ditolak",
    message: accepted
      ? `${playerName} menerima undangan bergabung dengan "${communityName}".`
      : `${playerName} menolak undangan bergabung dengan "${communityName}".`,
    data: { communityId, communityName, playerName, accepted },
    referenceId: communityId,
  });
}

/**
 * Beri tahu host utama bahwa ada pemain yang mengajukan menjadi host di
 * komunitasnya.
 */
export async function notifyCommunityHostRequest(
  mainHostId: string,
  communityId: string,
  communityName: string,
  playerName: string
): Promise<void> {
  await createNotification(mainHostId, {
    type: "community_host_request",
    title: "Pengajuan Menjadi Host",
    message: `${playerName} mengajukan diri sebagai host di "${communityName}".`,
    data: { communityId, communityName, playerName, kind: "join" },
    referenceId: communityId,
  });
}

/** Beri tahu Super Admin bahwa ada pendaftaran komunitas baru menunggu. */
export async function notifySuperAdminsHostRequest(input: {
  requestId: string;
  communityName: string;
  applicantName: string;
}): Promise<void> {
  const { data, error } = await admin()
    .from("user_roles")
    .select("user_id, roles!inner(code)")
    .is("revoked_at", null)
    .eq("roles.code", "super_admin");
  if (error) {
    console.error("Failed to load super admins for notification:", error.message);
    return;
  }

  const ids = Array.from(
    new Set((data ?? []).map((row) => row.user_id as string).filter(Boolean))
  );
  if (ids.length === 0) return;

  await createNotificationsForUsers(ids, {
    type: "community_host_request",
    title: "Pendaftaran Komunitas Baru",
    message: `${input.applicantName} mendaftarkan komunitas "${input.communityName}" dan menunggu persetujuan.`,
    data: {
      requestId: input.requestId,
      communityName: input.communityName,
      kind: "new",
    },
    referenceId: input.requestId,
  });
}

/** Beri tahu pemain tentang keputusan pengajuan host-nya. */
export async function notifyCommunityHostDecision(input: {
  userId: string;
  approved: boolean;
  kind: "join" | "new";
  communityName: string;
  communityId: string | null;
  note?: string | null;
}): Promise<void> {
  const approvedNew = input.approved && input.kind === "new";
  const approvedJoin = input.approved && input.kind === "join";
  const title = approvedNew
    ? "Komunitas Disetujui"
    : approvedJoin
    ? "Pengajuan Host Disetujui"
    : input.kind === "new"
    ? "Pendaftaran Komunitas Ditolak"
    : "Pengajuan Host Ditolak";
  const message = approvedNew
    ? `Komunitas "${input.communityName}" telah disetujui. Anda kini host utama komunitas tersebut.`
    : approvedJoin
    ? `Anda kini menjadi host di "${input.communityName}".`
    : `Pengajuan Anda untuk "${input.communityName}" ditolak.${
        input.note ? ` Catatan: ${input.note}` : ""
      }`;

  await createNotification(input.userId, {
    type: "community_host_decision",
    title,
    message,
    data: {
      kind: input.kind,
      approved: input.approved,
      communityId: input.communityId,
      communityName: input.communityName,
    },
    referenceId: input.communityId ?? undefined,
  });
}

export async function notifyTournamentRegistration(
  userId: string,
  tournamentId: string,
  tournamentTitle: string
): Promise<void> {
  await createNotification(userId, {
    type: "tournament_registration",
    title: "Pendaftaran Turnamen",
    message: `Anda telah terdaftar pada "${tournamentTitle}".`,
    data: { tournamentId, tournamentTitle },
    referenceId: tournamentId,
  });
}

export async function notifyAdminAnnouncement(
  userIds: string[],
  title: string,
  message: string,
  data?: Record<string, unknown>
): Promise<void> {
  await createNotificationsForUsers(userIds, {
    type: "admin_announcement",
    title,
    message,
    data,
  });
}

export async function notifyAdminsPendingRegistration(
  tournamentId: string,
  tournamentTitle: string,
  entryId: string
): Promise<void> {
  const { data, error } = await admin()
    .from("user_roles")
    .select("user_id, roles!inner(code)")
    .is("revoked_at", null)
    .in("roles.code", ["admin", "super_admin"]);
  if (error) {
    console.error("Failed to load admins for notification:", error.message);
    return;
  }
  const adminIds = Array.from(
    new Set((data ?? []).map((row) => row.user_id as string).filter(Boolean))
  );
  if (adminIds.length === 0) return;

  await createNotificationsForUsers(adminIds, {
    type: "tournament_registration",
    title: "Pendaftaran Baru Menunggu Persetujuan",
    message: `Pendaftaran baru untuk "${tournamentTitle}" menunggu persetujuan Anda.`,
    data: { tournamentId, tournamentTitle, entryId },
    referenceId: tournamentId,
  });
}
