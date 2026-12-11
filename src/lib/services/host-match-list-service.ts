import "server-only";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import {
  MATCH_CATEGORY_LABELS,
  VALID_CATEGORIES,
  matchStatusLabel,
  type MatchCategory,
} from "@/lib/matches/constants";

/**
 * Daftar pertandingan yang dibuat host, untuk halaman /host/matches.
 *
 * Hanya match milik host itu sendiri (organizer_id). `has_result` menentukan
 * apakah tombol Hapus ditampilkan: RPC menolak hapus match yang sudah punya
 * hasil, jadi UI tidak menawarkan aksi yang pasti gagal.
 */
export interface HostMatchRow {
  id: string;
  title: string;
  category_label: string;
  match_date: string;
  start_time: string;
  status: string;
  status_label: string;
  court_name: string | null;
  city_name: string | null;
  participant_count: number;
  has_result: boolean;
  can_delete: boolean;
  tournament_id: string | null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listHostCreatedMatches(
  hostId: string,
  limit = 30
): Promise<HostMatchRow[]> {
  if (!UUID_RE.test(hostId)) return [];
  const supabase = createClient();

  const { data, error } = await supabase
    .from("matches")
    .select(
      "id, title, match_date, start_time, status, metadata, tournament_id, tennis_courts(name), match_results(match_id)"
    )
    .eq("organizer_id", hostId)
    .order("match_date", { ascending: false })
    .order("start_time", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 100));

  if (error) {
    logError("host.matches.list", error, { hostId });
    throw new Error("Gagal memuat pertandingan Anda.");
  }

  const rows = (data ?? []) as Array<{
    id: string;
    title: string;
    match_date: string;
    start_time: string;
    status: string;
    metadata: Record<string, unknown> | null;
    tournament_id: string | null;
    tennis_courts: { name: string | null } | Array<{ name: string | null }> | null;
    match_results: Array<{ match_id: string }> | null;
  }>;

  if (rows.length === 0) return [];

  const matchIds = rows.map((row) => row.id);
  const { data: participantRows } = await supabase
    .from("match_participants")
    .select("match_id")
    .in("match_id", matchIds)
    .is("left_at", null);

  const countByMatch = new Map<string, number>();
  for (const participant of (participantRows ?? []) as Array<{ match_id: string }>) {
    countByMatch.set(participant.match_id, (countByMatch.get(participant.match_id) ?? 0) + 1);
  }

  return rows.map((row) => {
    const meta = (row.metadata ?? {}) as Record<string, unknown>;
    const court = Array.isArray(row.tennis_courts) ? row.tennis_courts[0] : row.tennis_courts;
    const hasResult = Array.isArray(row.match_results) && row.match_results.length > 0;
    return {
      id: row.id,
      title: row.title,
      category_label: categoryLabel(meta.category),
      match_date: row.match_date,
      start_time: row.start_time,
      status: row.status,
      status_label: matchStatusLabel(row.status),
      court_name:
        court?.name || (typeof meta.court_name === "string" ? meta.court_name : null),
      city_name: typeof meta.court_city === "string" ? meta.court_city : null,
      participant_count: countByMatch.get(row.id) ?? 0,
      has_result: hasResult,
      can_delete: !hasResult && row.tournament_id === null,
      tournament_id: row.tournament_id,
    };
  });
}

function categoryLabel(value: unknown): string {
  const category = typeof value === "string" ? value : "";
  if ((VALID_CATEGORIES as string[]).includes(category)) {
    return MATCH_CATEGORY_LABELS[category as MatchCategory];
  }
  return "Pertandingan";
}