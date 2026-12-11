import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { getHostCommunity, listCommunityMembers } from "@/lib/supabase/community-service";
import { hasRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { createNotificationsForUsers } from "@/lib/notifications/notification-service";
import { logError } from "@/lib/errors";
import { todayInPlatformTimeZone } from "@/lib/utils";
import {
  MATCH_CATEGORY_LABELS,
  VALID_CATEGORIES,
  logicalMaxPlayers,
  type MatchCategory,
} from "@/lib/matches/constants";
import {
  extensionForImageType,
  validatePhotoProof,
} from "@/lib/matches/photo-proof-core.mjs";
import {
  MATCH_PROOF_BUCKET,
  uploadMatchProofObject,
} from "@/lib/storage/supabase";

const RACE_TO = 6;
const CONFIRM_WINDOW_HOURS = 24;

export interface HostRecordInput {
  matchDate: string;
  /** Jam pertandingan (HH:mm) di zona WITA. Bila kosong, dianggap 00:00. */
  matchTime?: string;
  category: MatchCategory;
  team1UserIds: string[];
  team2UserIds: string[];
  team1Score: number;
  team2Score: number;
  winnerTeam: 1 | 2;
  photos: File[];
  /** Lokasi lapangan tempat pertandingan dicatat. Opsional untuk jalur Mexicano. */
  courtName?: string;
  courtProvince?: string;
  courtCity?: string;
  /** `mexicano` allows rematches and validates players against all MATCHPOIN accounts. */
  source?: "manual" | "mexicano";
  /** Stable client id used to block duplicate submissions of the same Mexicano match. */
  sourceId?: string | null;
}

export interface HostRecordResult {
  matchId: string;
  title: string;
  confirmDeadline: string;
  notifiedPlayers: number;
}

export class HostRecordError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "HostRecordError";
    this.status = status;
  }
}

/** Input perubahan skor match yang sudah tercatat. Susunan pemain tidak diubah. */
export interface HostScoreUpdateInput {
  team1Score: number;
  team2Score: number;
  winnerTeam: 1 | 2;
}

export interface HostScoreUpdateResult {
  matchId: string;
  team1Score: number;
  team2Score: number;
  confirmDeadline: string;
}

/**
 * Mengubah skor match Mexicano yang sudah disimpan host.
 *
 * Sebelum fitur ini, match yang sudah dikirim terkunci permanen: kesalahan ketik
 * skor hanya bisa diperbaiki lewat halaman detail match. Aturan yang dijaga:
 *
 *   - hanya host pencatat yang boleh mengubah (bukan peserta lain),
 *   - hanya hasil berstatus `pending`; hasil yang sudah `confirmed` sudah
 *     memengaruhi MPR sehingga tidak boleh diubah diam-diam,
 *   - susunan pemain tetap: yang diubah hanya skor dan pemenang, sehingga
 *     sourceId (idempotency key) tidak perlu berubah.
 */
export async function updateHostMatchScore(
  hostId: string,
  matchId: string,
  input: HostScoreUpdateInput
): Promise<HostScoreUpdateResult> {
  const admin = createAdminClient();
  if (!admin) {
    throw new HostRecordError("Konfigurasi server belum lengkap.", 500);
  }

  if (
    !Number.isInteger(input.team1Score) ||
    !Number.isInteger(input.team2Score) ||
    input.team1Score < 0 ||
    input.team2Score < 0
  ) {
    throw new HostRecordError("Skor harus berupa bilangan bulat dan tidak negatif.");
  }
  if (input.team1Score === input.team2Score) {
    throw new HostRecordError("Pertandingan tenis tidak boleh berakhir seri.");
  }
  const expectedWinner = input.team1Score > input.team2Score ? 1 : 2;
  if (input.winnerTeam !== expectedWinner) {
    throw new HostRecordError("Pemenang tidak sesuai dengan skor yang dimasukkan.");
  }

  const { data: match, error: matchError } = await admin
    .from("matches")
    .select("id, organizer_id, status, source, metadata, match_results(id, status, metadata)")
    .eq("id", matchId)
    .maybeSingle();

  if (matchError) {
    logError("host.score.load", matchError, { hostId, matchId });
    throw new HostRecordError("Gagal memuat pertandingan.", 500);
  }
  if (!match) {
    throw new HostRecordError("Pertandingan tidak ditemukan.", 404);
  }
  if (match.organizer_id !== hostId) {
    throw new HostRecordError("Hanya host yang mencatat pertandingan ini yang dapat mengubah skor.", 403);
  }
  if (match.source !== "mexicano") {
    throw new HostRecordError("Hanya skor match Mexicano yang dapat diubah dari jadwal.");
  }

  const resultRows = match.match_results;
  const result = Array.isArray(resultRows) ? resultRows[0] : resultRows;
  if (!result) {
    throw new HostRecordError("Skor pertandingan ini belum tersimpan.", 404);
  }
  if (result.status === "confirmed") {
    throw new HostRecordError(
      "Hasil sudah dikonfirmasi dan memengaruhi MPR, jadi skornya tidak dapat diubah.",
      409
    );
  }
  if (result.status === "under_review") {
    throw new HostRecordError("Hasil sedang ditinjau dan tidak dapat diubah.", 409);
  }

  const now = new Date();
  const confirmDeadline = addHours(now, CONFIRM_WINDOW_HOURS).toISOString();
  const resultMeta =
    result.metadata && typeof result.metadata === "object" && !Array.isArray(result.metadata)
      ? (result.metadata as Record<string, unknown>)
      : {};

  const { error: resultError } = await admin
    .from("match_results")
    .update({
      team1_score: input.team1Score,
      team2_score: input.team2Score,
      winner_team: input.winnerTeam,
      status: "pending",
      submitted_at: now.toISOString(),
      confirmed_at: null,
      disputed_at: null,
      // Batas konfirmasi dihitung ulang agar lawan meninjau skor yang terbaru.
      metadata: {
        ...resultMeta,
        dispute_deadline: confirmDeadline,
        status_actor: hostId,
        score_revised_at: now.toISOString(),
      },
    })
    .eq("match_id", matchId);

  if (resultError) {
    logError("host.score.update", resultError, { hostId, matchId });
    throw new HostRecordError(`Skor gagal diperbarui: ${resultError.message}`, 500);
  }

  const matchMeta =
    match.metadata && typeof match.metadata === "object" && !Array.isArray(match.metadata)
      ? (match.metadata as Record<string, unknown>)
      : {};

  const { error: statusError } = await admin
    .from("matches")
    .update({
      status: "pending",
      result_submitted_at: now.toISOString(),
      confirm_deadline: confirmDeadline,
      metadata: { ...matchMeta, confirm_deadline: confirmDeadline, status_actor: hostId },
    })
    .eq("id", matchId);

  if (statusError) {
    logError("host.score.status", statusError, { hostId, matchId });
  }

  return {
    matchId,
    team1Score: input.team1Score,
    team2Score: input.team2Score,
    confirmDeadline,
  };
}

function cleanIds(value: string[]): string[] {
  return Array.from(
    new Set(
      (Array.isArray(value) ? value : [])
        .map((id) => (typeof id === "string" ? id.trim() : ""))
        .filter((id) => id.length > 0)
    )
  );
}

function sameSet(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const set = new Set(left);
  return right.every((id) => set.has(id));
}

function addHours(date: Date, hours: number): Date {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

async function uploadPhotos(
  matchId: string,
  userId: string,
  photos: File[],
  uploadedPaths: string[]
): Promise<string[]> {
  const proofs: string[] = [];

  for (const photo of photos) {
    if (photo.size <= 0) continue;
    if (photo.size > 1024 * 1024) {
      throw new HostRecordError("Foto bukti maksimal 1 MB setelah dikompres.");
    }

    const bytes = new Uint8Array(await photo.arrayBuffer());
    // Foto dari host diperlakukan sama seperti foto dari pemain: format
    // diverifikasi dari isi berkas dan EXIF/GPS dibuang sebelum disimpan.
    const validation = validatePhotoProof(bytes);
    if (!validation.ok || !validation.type || !validation.bytes) {
      throw new HostRecordError(validation.error ?? "Foto bukti tidak valid.");
    }

    const extension = extensionForImageType(validation.type);
    if (!extension) {
      throw new HostRecordError("Format foto bukti tidak didukung.");
    }

    const path = await uploadMatchProofObject({
      matchId,
      userId,
      bytes: validation.bytes,
      contentType: validation.type,
      extension,
    });

    proofs.push(path);
    uploadedPaths.push(path);
  }

  return proofs;
}

export async function recordHostMatch(
  hostId: string,
  input: HostRecordInput
): Promise<HostRecordResult> {
  const admin = createAdminClient();
  if (!admin) {
    throw new HostRecordError("Konfigurasi server belum lengkap.", 500);
  }

  if (!VALID_CATEGORIES.includes(input.category)) {
    throw new HostRecordError("Kategori pertandingan tidak valid.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.matchDate ?? "")) {
    throw new HostRecordError("Tanggal pertandingan tidak valid.");
  }
  if (input.matchDate > todayInPlatformTimeZone()) {
    throw new HostRecordError("Tanggal pertandingan tidak boleh di masa depan.");
  }

  // Jam pertandingan bersifat informatif: disimpan di `start_time` agar kartu
  // dan detail pertandingan menampilkan kapan laga dimainkan. Nilai lama yang
  // tidak mengirim jam tetap diterima sebagai 00:00.
  const rawMatchTime = (input.matchTime ?? "").trim();
  const matchTime = rawMatchTime ? rawMatchTime.slice(0, 5) : "00:00";
  if (!/^\d{2}:\d{2}$/.test(matchTime)) {
    throw new HostRecordError("Jam pertandingan tidak valid.");
  }
  const [matchHour, matchMinute] = matchTime.split(":").map(Number);
  if (matchHour > 23 || matchMinute > 59) {
    throw new HostRecordError("Jam pertandingan tidak valid.");
  }

  // Lokasi lapangan opsional; bila diisi, batasi panjangnya agar metadata tetap
  // wajar dan aman ditampilkan di kartu pertandingan.
  const courtName = (input.courtName ?? "").trim();
  const courtProvince = (input.courtProvince ?? "").trim();
  const courtCity = (input.courtCity ?? "").trim();
  if (courtName.length > 120) {
    throw new HostRecordError("Nama lapangan maksimal 120 karakter.");
  }
  if (courtProvince.length > 80 || courtCity.length > 80) {
    throw new HostRecordError("Provinsi atau kota maksimal 80 karakter.");
  }

  const playersPerTeam = input.category.includes("singles") ? 1 : 2;
  const team1 = cleanIds(input.team1UserIds);
  const team2 = cleanIds(input.team2UserIds);
  if (team1.length !== playersPerTeam || team2.length !== playersPerTeam) {
    throw new HostRecordError(
      playersPerTeam === 1
        ? "Pertandingan tunggal wajib memiliki 1 pemain di setiap tim."
        : "Pertandingan ganda wajib memiliki 2 pemain di setiap tim."
    );
  }

  const allPlayers = [...team1, ...team2];
  if (new Set(allPlayers).size !== allPlayers.length) {
    throw new HostRecordError("Setiap pemain hanya boleh mengisi satu posisi.");
  }
  if (allPlayers.includes(hostId) && !team1.includes(hostId)) {
    throw new HostRecordError("Host yang ikut bermain harus berada di Tim 1.");
  }

  if (
    !Number.isInteger(input.team1Score) ||
    !Number.isInteger(input.team2Score) ||
    input.team1Score < 0 ||
    input.team2Score < 0
  ) {
    throw new HostRecordError("Skor harus berupa bilangan bulat dan tidak negatif.");
  }
  if (input.team1Score === input.team2Score) {
    throw new HostRecordError("Pertandingan tenis tidak boleh berakhir seri.");
  }

  const expectedWinner = input.team1Score > input.team2Score ? 1 : 2;
  if (input.winnerTeam !== expectedWinner) {
    throw new HostRecordError("Pemenang tidak sesuai dengan skor yang dimasukkan.");
  }
  // Skor tidak dibatasi format apa pun. Race to 6 dan pergantian lapangan pada
  // game ke-3 hanyalah saran; host bebas memakai format lain. MPR hanya
  // bergantung pada menang/kalah, bukan besar skor.

  const isMexicano = input.source === "mexicano";
  const sourceId = isMexicano ? (input.sourceId ?? "").trim() : "";
  const community = await getHostCommunity(hostId);
  // Admin dan Super Admin bebas mencatat pemain mana pun, termasuk di luar
  // komunitas dan tanpa harus memiliki komunitas sendiri.
  const isAdmin = hasRole(await getUserRoles(hostId), "admin");
  if (!community && !isMexicano && !isAdmin) {
    throw new HostRecordError("Buat komunitas terlebih dahulu sebelum mencatat hasil.");
  }

  let nameOf: (playerId: string) => string;
  if (isMexicano || isAdmin) {
    const { data: users, error: usersError } = await admin
      .from("users")
      .select("id, full_name, email")
      .in("id", allPlayers);

    if (usersError) {
      logError("host.record.player_lookup", usersError, { hostId });
      throw new HostRecordError("Gagal memeriksa data pemain.", 500);
    }

    const rows = (users ?? []) as {
      id: string;
      full_name: string | null;
      email: string | null;
    }[];
    const found = new Set(rows.map((row) => row.id));
    for (const playerId of allPlayers) {
      if (!found.has(playerId)) {
        throw new HostRecordError(
          "Semua pemain harus terdaftar di MATCHPOIN.",
          403
        );
      }
    }

    const names = new Map(
      rows.map((row) => [row.id, row.full_name || row.email || "Pemain"])
    );
    nameOf = (playerId) =>
      playerId === hostId
        ? community?.admin_name || names.get(playerId) || "Host"
        : names.get(playerId) || "Pemain";
  } else {
    const members = await listCommunityMembers(community!.id);
    const memberNames = new Map(
      members.map((member) => [
        member.user_id,
        member.full_name || member.email || "Pemain",
      ])
    );
    const allowedPlayers = new Set([hostId, ...members.map((member) => member.user_id)]);
    for (const playerId of allPlayers) {
      if (!allowedPlayers.has(playerId)) {
        throw new HostRecordError(
          "Semua pemain harus menjadi anggota komunitas Anda.",
          403
        );
      }
    }

    nameOf = (playerId) =>
      playerId === hostId
        ? community!.admin_name || "Host"
        : memberNames.get(playerId) || "Pemain";
  }

  const titlePrefix = isMexicano ? "Mexicano" : "Catatan Host";
  const title = `${titlePrefix}: ${team1.map(nameOf).join(" & ")} vs ${team2
    .map(nameOf)
    .join(" & ")}`.slice(0, 100);

  // Duplicate guard: the same host cannot record the same teams twice on the
  // same date for the same category. A double click or a retried request is
  // rejected before any new match row is written.
  const { data: existingMatches, error: existingError } = await admin
    .from("matches")
    .select("id, metadata, match_participants(user_id, team), match_results(id)")
    .eq("organizer_id", hostId)
    .eq("match_date", input.matchDate)
    .neq("status", "cancelled");

  if (existingError) {
    logError("host.record.duplicate_check", existingError, { hostId });
    throw new HostRecordError("Gagal memeriksa duplikasi hasil pertandingan.", 500);
  }

  const duplicate = (existingMatches ?? []).find((match) => {
    const metadata = (match.metadata ?? {}) as Record<string, unknown>;
    if (metadata.category !== input.category) return false;
    const resultRows = match.match_results;
    const hasResult = Array.isArray(resultRows)
      ? resultRows.length > 0
      : Boolean(resultRows);
    if (!hasResult) return false;
    const participants = (match.match_participants ?? []) as {
      user_id: string;
      team: number | null;
    }[];
    const existingTeam1 = participants
      .filter((participant) => (participant.team ?? 1) === 1)
      .map((participant) => participant.user_id);
    const existingTeam2 = participants
      .filter((participant) => participant.team === 2)
      .map((participant) => participant.user_id);
    return sameSet(existingTeam1, team1) && sameSet(existingTeam2, team2);
  });

  // Mexicano schedules may repeat the same pairing. Use the client-side match
  // id as an idempotency key instead of rejecting every rematch.
  const sourceDuplicate = sourceId
    ? (existingMatches ?? []).find((match) => {
        const metadata = (match.metadata ?? {}) as Record<string, unknown>;
        return metadata.source === "mexicano" && metadata.source_id === sourceId;
      })
    : undefined;

  const blockedSubmission = isMexicano ? sourceDuplicate : duplicate;
  if (blockedSubmission) {
    throw new HostRecordError(
      isMexicano
        ? "Skor match Mexicano ini sudah dicatat."
        : "Hasil pertandingan untuk susunan pemain ini pada tanggal tersebut sudah dicatat.",
      409
    );
  }

  const now = new Date();
  const confirmDeadline = addHours(now, CONFIRM_WINDOW_HOURS).toISOString();
  const matchId = randomUUID();
  const uploadedPaths: string[] = [];
  // Bekukan susunan pemain saat hasil dicatat agar kartu aktivitas di
  // `/matches` tidak berubah bila roster diedit setelahnya.
  const teamSnapshot = {
    team1: team1.map((playerId) => ({
      userId: playerId,
      name: nameOf(playerId),
      rating: null,
      isOrganizer: playerId === hostId,
    })),
    team2: team2.map((playerId) => ({
      userId: playerId,
      name: nameOf(playerId),
      rating: null,
      isOrganizer: false,
    })),
  };

  try {
    const { error: matchError } = await admin.from("matches").insert({
      id: matchId,
      title,
      description: null,
      court_id: null,
      organizer_id: hostId,
      community_id: community?.id ?? null,
      match_date: input.matchDate,
      start_time: `${matchTime}:00`,
      duration_minutes: 90,
      max_players: logicalMaxPlayers(input.category),
      current_players: 0,
      status: "pending",
      is_private: true,
      source: isMexicano ? "mexicano" : "manual",
      source_id: sourceId || null,
      submitted_by: hostId,
      submitted_at: now.toISOString(),
      confirm_deadline: confirmDeadline,
      // Results entered by a host affect MPR. Flag lama tetap ditulis untuk
      // kompatibilitas data, tetapi tidak lagi dibaca oleh logika rating.
      is_ranked: true,
      ranked_by: hostId,
      ranked_at: now.toISOString(),
      metadata: {
        category: input.category,
        category_label: MATCH_CATEGORY_LABELS[input.category],
        match_type: "private",
        tournament_id: null,
        umpire_option: "tanpa_wasit",
        umpire_name: null,
        race_to: RACE_TO,
        court_switch_at: 3,
        court_swapped: false,
        manual_court: true,
        court_name: courtName || (isMexicano ? "Mexicano" : "Catatan Host"),
        court_province: courtProvince || null,
        court_city: courtCity || null,
        court_address:
          [courtName, courtCity, courtProvince].filter(Boolean).join(", ") || null,
        recorded_by_host: true,
        is_ranked: true,
        ranked_by: hostId,
        ranked_at: now.toISOString(),
        source: isMexicano ? "mexicano" : "manual",
        source_id: sourceId || null,
        submitted_by: hostId,
        status_actor: hostId,
        confirm_deadline: confirmDeadline,
      },
    });

    if (matchError) {
      if (matchError.code === "23505") {
        throw new HostRecordError(
          isMexicano
            ? "Skor match Mexicano ini sudah dicatat."
            : "Hasil pertandingan ini sudah dicatat.",
          409
        );
      }
      throw new HostRecordError(
        `Pertandingan gagal dibuat: ${matchError.message}`,
        500
      );
    }

    const participantRows = [
      ...team1.map((playerId, index) => ({
        match_id: matchId,
        user_id: playerId,
        is_organizer: playerId === hostId,
        team: 1,
        metadata: {
          status: "confirmed",
          role: index === 0 ? "team1_captain" : "team1_partner",
          added_by: hostId,
        },
        confirmed_at: now.toISOString(),
      })),
      ...team2.map((playerId, index) => ({
        match_id: matchId,
        user_id: playerId,
        is_organizer: false,
        team: 2,
        metadata: {
          status: "confirmed",
          role: index === 0 ? "team2_captain" : "team2_partner",
          added_by: hostId,
        },
        confirmed_at: now.toISOString(),
      })),
    ];

    const { error: participantError } = await admin
      .from("match_participants")
      .insert(participantRows);
    if (participantError) {
      throw new HostRecordError(
        `Pemain gagal disimpan: ${participantError.message}`,
        500
      );
    }

    const photoProofs = await uploadPhotos(matchId, hostId, input.photos ?? [], uploadedPaths);

    const { error: resultError } = await admin.from("match_results").insert({
      match_id: matchId,
      team1_score: input.team1Score,
      team2_score: input.team2Score,
      winner_team: input.winnerTeam,
      submitted_by: hostId,
      status: "pending",
      submitted_at: now.toISOString(),
      metadata: {
        photo_urls: [],
        photo_proofs: photoProofs,
        dispute_deadline: confirmDeadline,
        submitted_via: isMexicano ? "host_mexicano" : "host_record",
        status_actor: hostId,
        team_snapshot: teamSnapshot,
        snapshot_at: now.toISOString(),
      },
    });

    if (resultError) {
      throw new HostRecordError(`Hasil gagal disimpan: ${resultError.message}`, 500);
    }
  } catch (error) {
    await admin.from("matches").delete().eq("id", matchId);
    if (uploadedPaths.length > 0) {
      try {
        await admin.storage.from(MATCH_PROOF_BUCKET).remove(uploadedPaths);
      } catch {
        // Best effort cleanup; the failed submission must still surface.
      }
    }
    if (error instanceof HostRecordError) throw error;
    logError("host.record.create", error, { hostId, matchId });
    throw new HostRecordError("Hasil pertandingan gagal dicatat.", 500);
  }

  const recipients = Array.from(new Set(allPlayers.filter((playerId) => playerId !== hostId)));
  try {
    await createNotificationsForUsers(recipients, {
      type: "match_challenge",
      title: "Hasil Pertandingan Menunggu Konfirmasi",
      message: `Hasil "${title}" menunggu konfirmasi Anda. Terima atau sanggah dalam 24 jam.`,
      data: { matchId, matchTitle: title, resultStatus: "pending" },
      referenceId: matchId,
    });
  } catch (error) {
    logError("host.record.notify", error, { hostId, matchId });
  }

  return {
    matchId,
    title,
    confirmDeadline,
    notifiedPlayers: recipients.length,
  };
}
