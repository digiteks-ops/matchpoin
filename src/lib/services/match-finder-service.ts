import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";
import { sendMatchInvitations, type SendInvitationsResult } from "@/lib/services/match-invite-service";
import { pickMatchFinderCandidates } from "@/lib/matches/host-match-core.mjs";
import { MPR_DEFAULT_INITIAL_RATING } from "@/lib/rating/mpr-core.mjs";
import { MAX_INVITES_PER_SEND } from "@/lib/notifications/whatsapp-core.mjs";

/**
 * "Carikan Sparring" (Phase 2).
 *
 * Host memilih rentang MPR minimal–maksimal saat membuat pertandingan. Setelah
 * pertandingan tersimpan, sistem mencari pemain yang MPR-nya di dalam rentang
 * tersebut lalu mengirim undangan lewat alur undangan yang sudah ada
 * (`sendMatchInvitations`): baris `match_invitations`, antrean WhatsApp, dan
 * notifikasi dalam aplikasi. Batas 50 undangan per pengiriman tetap berlaku.
 */

export interface MatchFinderResult extends SendInvitationsResult {
  /** Jumlah kandidat yang lolos filter sebelum batas per pengiriman. */
  candidates: number;
}

function admin() {
  const client = createAdminClient();
  if (!client) throw new Error("Layanan undangan belum dikonfigurasi di server.");
  return client;
}

export async function sendMatchFinderInvitations(input: {
  matchId: string;
  creatorId: string;
  minRating?: number | null;
  maxRating?: number | null;
  gender?: string | null;
}): Promise<MatchFinderResult> {
  const minRating = Number.isFinite(Number(input.minRating)) ? Number(input.minRating) : null;
  const maxRating = Number.isFinite(Number(input.maxRating)) ? Number(input.maxRating) : null;

  // Pemain yang sudah menjadi peserta atau sudah diundang tidak perlu ditawar
  // lagi; keduanya disaring sebelum undangan dikirim.
  const [{ data: participantRows }, { data: invitationRows }] = await Promise.all([
    admin()
      .from("match_participants")
      .select("user_id")
      .eq("match_id", input.matchId)
      .is("left_at", null),
    admin()
      .from("match_invitations")
      .select("invitee_id")
      .eq("match_id", input.matchId),
  ]);

  const excludeUserIds = [
    input.creatorId,
    ...((participantRows ?? []) as Array<{ user_id: string }>).map((row) => row.user_id),
    ...((invitationRows ?? []) as Array<{ invitee_id: string }>).map((row) => row.invitee_id),
  ];

  let players: Array<{ user_id: string; display_name: string | null; full_name: string | null; gender: string | null; current_rating: number | string | null }> = [];
  let query = admin()
    .from("public_players")
    .select("user_id, display_name, full_name, gender, current_rating")
    .not("current_rating", "is", null)
    .order("current_rating", { ascending: true })
    .limit(200);
  if (minRating !== null) query = query.gte("current_rating", minRating);
  if (maxRating !== null) query = query.lte("current_rating", maxRating);

  const { data, error } = await query;
  if (error) throw error;
  players = (data ?? []) as typeof players;

  const candidates = pickMatchFinderCandidates(
    players.map((row) => ({
      userId: row.user_id,
      displayName: row.display_name || row.full_name || "Pemain",
      rating: row.current_rating,
      gender: row.gender,
    })),
    {
      minRating,
      maxRating,
      excludeUserIds,
      gender: input.gender ?? "any",
      limit: MAX_INVITES_PER_SEND,
    }
  );

  if (candidates.length === 0) {
    return {
      candidates: 0,
      created: 0,
      duplicates: 0,
      queued: 0,
      manual: 0,
      failed: 0,
      provider: "wame",
      invitations: [],
    };
  }

  try {
    const result = await sendMatchInvitations({
      matchId: input.matchId,
      creatorId: input.creatorId,
      targetRating:
        minRating !== null && maxRating !== null
          ? Math.round((minRating + maxRating) / 2)
          : minRating ?? maxRating ?? MPR_DEFAULT_INITIAL_RATING,
      selectedUserIds: candidates.map((candidate) => candidate.userId),
      minRating,
      maxRating,
      gender: input.gender ?? null,
    });
    return { ...result, candidates: candidates.length };
  } catch (error) {
    logError("match.finder.send", error, { matchId: input.matchId, creatorId: input.creatorId });
    throw error;
  }
}
