import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";
import {
  RATING_JUMP_ALERT,
  SAME_PAIR_MAX_MATCHES,
  SAME_PAIR_WINDOW_DAYS,
} from "@/lib/matches/challenge-core.mjs";

export interface ReviewParticipant {
  userId: string;
  name: string;
  team: number | null;
  isOrganizer: boolean;
}

export interface ReviewMatch {
  id: string;
  title: string;
  matchDate: string;
  startTime: string;
  category: string;
  matchStatus: string;
  resultStatus: string | null;
  team1Score: number | null;
  team2Score: number | null;
  winnerTeam: number | null;
  submittedBy: string | null;
  submittedByName: string | null;
  submittedAt: string | null;
  confirmedAt: string | null;
  disputeReason: string | null;
  resolutionReason: string | null;
  participants: ReviewParticipant[];
}

export interface SuspiciousPair {
  key: string;
  names: string[];
  count: number;
  matchIds: string[];
}

export interface RatingJumpFlag {
  userId: string;
  name: string;
  matchId: string;
  matchTitle: string;
  delta: number;
  createdAt: string;
}

export interface AdminReviewQueue {
  disputed: ReviewMatch[];
  confirmed: ReviewMatch[];
  repeatedPairs: SuspiciousPair[];
  ratingJumps: RatingJumpFlag[];
}

type ParticipantRow = {
  user_id: string;
  team: number | null;
  is_organizer: boolean | null;
  metadata: unknown;
};

type ResultRow = {
  team1_score: number | null;
  team2_score: number | null;
  winner_team: number | null;
  status: string | null;
  submitted_by: string | null;
  submitted_at: string | null;
  confirmed_at: string | null;
  resolution_notes: string | null;
  metadata: unknown;
};

type MatchRow = {
  id: string;
  title: string | null;
  match_date: string;
  start_time: string;
  status: string | null;
  result_confirmed_at: string | null;
  metadata: unknown;
  match_results: ResultRow[] | ResultRow | null;
  match_participants: ParticipantRow[] | null;
};

function metaObject(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstResult(value: MatchRow["match_results"]): ResultRow | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

function participantStatus(row: ParticipantRow): string {
  return String(metaObject(row.metadata).status ?? "confirmed");
}

function isActive(row: ParticipantRow): boolean {
  return Boolean(row.is_organizer) || participantStatus(row) === "confirmed";
}

async function loadNames(userIds: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return names;

  const admin = createAdminClient();
  if (!admin) return names;

  const { data, error } = await admin
    .from("public_players")
    .select("user_id, full_name, display_name")
    .in("user_id", unique);
  if (error) {
    logError("admin.review.names", error);
    return names;
  }

  for (const row of (data ?? []) as {
    user_id: string;
    full_name: string | null;
    display_name: string | null;
  }[]) {
    names.set(row.user_id, row.full_name || row.display_name || "Pemain");
  }
  return names;
}

function mapReviewMatch(row: MatchRow, names: Map<string, string>): ReviewMatch {
  const result = firstResult(row.match_results);
  const meta = metaObject(row.metadata);
  const resultMeta = metaObject(result?.metadata);
  const participants = (row.match_participants ?? []).map((participant) => ({
    userId: participant.user_id,
    name: names.get(participant.user_id) ?? "Pemain",
    team: participant.team,
    isOrganizer: Boolean(participant.is_organizer),
  }));

  return {
    id: row.id,
    title: row.title ?? "Pertandingan",
    matchDate: row.match_date,
    startTime: row.start_time,
    category: typeof meta.category === "string" ? meta.category : "mens_singles",
    matchStatus: row.status ?? "open",
    resultStatus: result?.status ?? null,
    team1Score: result?.team1_score ?? null,
    team2Score: result?.team2_score ?? null,
    winnerTeam: result?.winner_team ?? null,
    submittedBy: result?.submitted_by ?? null,
    submittedByName: result?.submitted_by
      ? names.get(result.submitted_by) ?? "Pemain"
      : null,
    submittedAt: result?.submitted_at ?? null,
    confirmedAt: row.result_confirmed_at ?? result?.confirmed_at ?? result?.submitted_at ?? null,
    disputeReason:
      (typeof resultMeta.dispute_reason === "string" && resultMeta.dispute_reason) ||
      (typeof meta.status_reason === "string" && meta.status_reason) ||
      null,
    resolutionReason:
      result?.resolution_notes ||
      (typeof resultMeta.resolution_reason === "string" ? resultMeta.resolution_reason : null),
    participants,
  };
}

async function loadReviewMatches(status: string[], limit: number): Promise<ReviewMatch[]> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Konfigurasi server admin belum lengkap.");

  const { data, error } = await admin
    .from("matches")
    .select(
      "id, title, match_date, start_time, status, result_confirmed_at, metadata, match_results(team1_score, team2_score, winner_team, status, submitted_by, submitted_at, confirmed_at, resolution_notes, metadata), match_participants(user_id, team, is_organizer, metadata)"
    )
    .in("status", status)
    .order("match_date", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`Gagal memuat antrean admin: ${error.message}`);

  const rows = (data ?? []) as unknown as MatchRow[];
  const ids = new Set<string>();
  for (const row of rows) {
    for (const participant of row.match_participants ?? []) ids.add(participant.user_id);
    const result = firstResult(row.match_results);
    if (result?.submitted_by) ids.add(result.submitted_by);
  }
  const names = await loadNames(Array.from(ids));
  return rows.map((row) => mapReviewMatch(row, names));
}

async function loadRepeatedPairs(): Promise<SuspiciousPair[]> {
  const admin = createAdminClient();
  if (!admin) return [];

  const since = new Date(
    Date.now() - SAME_PAIR_WINDOW_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

  const { data, error } = await admin
    .from("matches")
    .select("id, title, match_participants(user_id, team, is_organizer, metadata)")
    .gte("created_at", since)
    .in("status", ["open", "full", "pending", "confirmed", "disputed", "completed"]);

  if (error) {
    logError("admin.review.pairs", error);
    return [];
  }

  const pairs = new Map<string, { userIds: string[]; matchIds: string[] }>();
  for (const row of (data ?? []) as unknown as {
    id: string;
    match_participants: ParticipantRow[] | null;
  }[]) {
    const active = (row.match_participants ?? []).filter(isActive).map((p) => p.user_id);
    const unique = Array.from(new Set(active));
    if (unique.length !== 2) continue;
    const key = [...unique].sort().join(":");
    const entry = pairs.get(key) ?? { userIds: [...unique].sort(), matchIds: [] };
    entry.matchIds.push(row.id);
    pairs.set(key, entry);
  }

  const flagged = Array.from(pairs.entries()).filter(
    ([, value]) => value.matchIds.length >= SAME_PAIR_MAX_MATCHES
  );
  if (flagged.length === 0) return [];

  const names = await loadNames(flagged.flatMap(([, value]) => value.userIds));
  return flagged.map(([key, value]) => ({
    key,
    names: value.userIds.map((id) => names.get(id) ?? "Pemain"),
    count: value.matchIds.length,
    matchIds: value.matchIds,
  }));
}

async function loadRatingJumps(): Promise<RatingJumpFlag[]> {
  const admin = createAdminClient();
  if (!admin) return [];

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("rating_history")
    .select("user_id, match_id, old_rating, new_rating, created_at")
    .gte("created_at", since)
    .is("reversed_at", null)
    .order("created_at", { ascending: false })
    .limit(200);

  if (error) {
    logError("admin.review.jumps", error);
    return [];
  }

  const rows = ((data ?? []) as {
    user_id: string;
    match_id: string;
    old_rating: number | null;
    new_rating: number | null;
    created_at: string;
  }[]).filter((row) => {
    const delta = Number(row.new_rating ?? 0) - Number(row.old_rating ?? 0);
    return Math.abs(delta) >= RATING_JUMP_ALERT;
  });
  if (rows.length === 0) return [];

  const names = await loadNames(rows.map((row) => row.user_id));
  const matchIds = Array.from(new Set(rows.map((row) => row.match_id)));
  const { data: matches } = await admin
    .from("matches")
    .select("id, title")
    .in("id", matchIds);
  const titles = new Map(
    ((matches ?? []) as { id: string; title: string | null }[]).map((match) => [
      match.id,
      match.title ?? "Pertandingan",
    ])
  );

  return rows.map((row) => ({
    userId: row.user_id,
    name: names.get(row.user_id) ?? "Pemain",
    matchId: row.match_id,
    matchTitle: titles.get(row.match_id) ?? "Pertandingan",
    delta: Math.round(Number(row.new_rating ?? 0) - Number(row.old_rating ?? 0)),
    createdAt: row.created_at,
  }));
}

const CONFIRMED_RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;

export async function getAdminReviewQueue(): Promise<AdminReviewQueue> {
  const [disputed, confirmedRaw, repeatedPairs, ratingJumps] = await Promise.all([
    loadReviewMatches(["disputed"], 200),
    loadReviewMatches(["confirmed"], 100),
    loadRepeatedPairs(),
    loadRatingJumps(),
  ]);

  const cutoff = Date.now() - CONFIRMED_RECENT_WINDOW_MS;
  const confirmed = confirmedRaw.filter((match) => {
    const ts = match.confirmedAt
      ? Date.parse(match.confirmedAt)
      : Date.parse(`${match.matchDate}T23:59:59+08:00`);
    return Number.isFinite(ts) && ts >= cutoff;
  });

  return { disputed, confirmed, repeatedPairs, ratingJumps };
}
