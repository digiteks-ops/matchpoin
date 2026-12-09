import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { leagueClassOfRating } from "@/lib/tournaments/league-core.mjs";
import { buildGlobalStandings } from "@/lib/tournaments/qualification-core.mjs";

export interface TournamentListItem {
  id: string;
  name: string;
  slug: string | null;
  category: string;
  season: string;
  league_key: string | null;
  league_name: string | null;
  start_date: string;
  end_date: string;
  main_event_start_date: string | null;
  main_event_end_date: string | null;
  registration_deadline: string | null;
  status: string;
  max_participants: number;
  registration_count: number;
  pending_count: number;
  is_registered: boolean;
  my_status: string | null;
}

export interface TournamentPartner {
  id: string;
  name: string;
  gender: string | null;
}

export interface LeagueOverview {
  league: {
    id: string;
    name: string;
    category: string;
    season: string;
    start_date: string;
    end_date: string;
    status: string;
    max_participants: number;
  } | null;
  participants: Array<{
    entryId: string;
    userId: string;
    name: string;
    avatarUrl: string | null;
    province: string | null;
    cityName: string | null;
    joinedAt: string | null;
    rating: number | null;
  }>;
  standings: Array<{
    entryId: string;
    name: string;
    avatarUrl: string | null;
    province: string | null;
    cityName: string | null;
    points: number;
    wins: number;
    losses: number;
    matchesPlayed: number;
    gamesFor: number;
    gamesAgainst: number;
    gameDiff: number;
    rank: number;
    needsTiebreak: boolean;
    level: string | null;
    rating: number | null;
  }>;
}

function client() {
  return createClient();
}

/**
 * Server-side reader for registration rows. RLS now limits players to their own
 * registrations, so quota counts, partner exclusions and public league rosters
 * are read with the service role (the data returned to the browser is filtered
 * to public-safe fields by each caller).
 */
function dataClient() {
  return createAdminClient() ?? createClient();
}

interface RegistrationCountRow {
  tournament_id: string;
  accepted: number;
  pending: number;
}

export async function getTournamentList(userId: string | null): Promise<TournamentListItem[]> {
  const supabase = client();
  const data = dataClient();
  const { data: tournaments, error } = await supabase
    .from("tournaments")
    .select(
      "id, name, slug, category, season, league_key, league_name, start_date, end_date, main_event_start_date, main_event_end_date, registration_deadline, status, max_participants"
    )
    .eq("is_league", true)
    .order("start_date", { ascending: true })
    .order("name", { ascending: true });
  if (error) throw new Error(`Gagal memuat kompetisi: ${error.message}`);

  const ids = (tournaments ?? []).map((row) => row.id);

  // Quota counts come from a definer RPC that only exposes aggregates. If that
  // RPC is unavailable (migration 00021 not applied yet), fall back to a bounded
  // server-side count so the quota never silently shows 0.
  const { data: countRows, error: countError } = await data.rpc("league_registration_counts");
  const counts = new Map<string, RegistrationCountRow>();
  if (!countError && Array.isArray(countRows)) {
    for (const row of countRows as RegistrationCountRow[]) {
      counts.set(row.tournament_id, row);
    }
  } else if (ids.length) {
    const { data: rows } = await data
      .from("tournament_participants")
      .select("tournament_id, entry_id, id, status, entry_role")
      .in("tournament_id", ids)
      .limit(5000);
    const accepted = new Map<string, Set<string>>();
    const pending = new Map<string, Set<string>>();
    for (const row of rows ?? []) {
      const key = row.entry_id ?? row.id;
      if (row.status === "accepted" || row.status === "confirmed") {
        const set = accepted.get(row.tournament_id) ?? new Set<string>();
        set.add(key);
        accepted.set(row.tournament_id, set);
      } else if (row.status === "pending" && row.entry_role === "captain") {
        const set = pending.get(row.tournament_id) ?? new Set<string>();
        set.add(key);
        pending.set(row.tournament_id, set);
      }
    }
    for (const id of ids) {
      counts.set(id, {
        tournament_id: id,
        accepted: accepted.get(id)?.size ?? 0,
        pending: pending.get(id)?.size ?? 0,
      });
    }
  }

  // The session client only returns the caller's own registrations under RLS.
  const { data: entries } =
    userId && ids.length
      ? await supabase
          .from("tournament_participants")
          .select("tournament_id, user_id, entry_id, status")
          .in("tournament_id", ids)
          .eq("user_id", userId)
      : {
          data: [] as Array<{
            tournament_id: string;
            user_id: string;
            entry_id: string | null;
            status: string;
          }>,
        };

  const statusForUser = new Map<string, string>();
  for (const entry of entries ?? []) {
    if (userId && entry.user_id === userId) {
      const current = statusForUser.get(entry.tournament_id);
      if (!current || current === "rejected" || entry.status !== "rejected") {
        statusForUser.set(entry.tournament_id, entry.status);
      }
    }
  }

  return (tournaments ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug ?? null,
    category: row.category ?? "mens_singles",
    season: row.season ?? "Musim 1 2027",
    league_key: row.league_key ?? null,
    league_name: row.league_name ?? null,
    start_date: row.start_date,
    end_date: row.end_date,
    main_event_start_date: row.main_event_start_date ?? null,
    main_event_end_date: row.main_event_end_date ?? null,
    registration_deadline: row.registration_deadline ?? null,
    status: row.status,
    max_participants: Number(row.max_participants),
    registration_count: Number(counts.get(row.id)?.accepted ?? 0),
    pending_count: Number(counts.get(row.id)?.pending ?? 0),
    is_registered: Boolean(statusForUser.get(row.id) && statusForUser.get(row.id) !== "rejected"),
    my_status: statusForUser.get(row.id) ?? null,
  }));
}

export async function getTournamentPartners(
  tournamentId: string,
  userId: string,
  category?: string | null
): Promise<TournamentPartner[] | null> {
  const supabase = client();
  const data = dataClient();
  const { data: tournament, error } = await supabase
    .from("tournaments")
    .select("id")
    .eq("id", tournamentId)
    .eq("is_league", true)
    .maybeSingle();
  if (error) throw new Error(`Gagal memuat kompetisi: ${error.message}`);
  if (!tournament) return null;

  const { data: players, error: playerError } = await supabase
    .from("public_players")
    .select("user_id, display_name, full_name, gender")
    .neq("user_id", userId)
    .order("display_name", { ascending: true })
    .limit(200);
  if (playerError) throw new Error(`Gagal memuat calon partner: ${playerError.message}`);

  let takenQuery = data
    .from("tournament_participants")
    .select("user_id")
    .eq("tournament_id", tournamentId)
    .neq("status", "rejected");
  if (category) takenQuery = takenQuery.eq("category", category);
  const { data: entries } = await takenQuery;
  const taken = new Set((entries ?? []).map((entry) => entry.user_id));

  return (players ?? [])
    .filter((player) => !taken.has(player.user_id))
    .slice(0, 100)
    .map((player) => ({
      id: player.user_id,
      name: player.display_name || player.full_name || "Pemain MATCHPOIN",
      gender: (player as { gender?: string | null }).gender ?? null,
    }));
}

export async function getLeagueOverview(category: string): Promise<LeagueOverview> {
  const supabase = client();
  const data = dataClient();
  const { data: league, error } = await supabase
    .from("tournaments")
    .select("id, name, category, season, start_date, end_date, status, max_participants")
    .eq("category", category)
    .eq("is_league", true)
    .order("start_date", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`Gagal memuat turnamen: ${error.message}`);
  if (!league) return { league: null, participants: [], standings: [] };

  // Klasemen bersifat global: SEMUA pertandingan terkonfirmasi pada kategori
  // ini dihitung, baik yang dibuat Host Komunitas maupun pemain biasa. Tidak
  // ada pendaftaran khusus; pemain yang punya hasil langsung masuk klasemen.
  // `match_results!inner` + filter status membuat hanya pertandingan yang sudah
  // dikonfirmasi yang diambil, sehingga payload jauh lebih kecil.
  const { data: qualificationMatches, error: matchError } = await data
    .from("matches")
    .select(
      "id, metadata, match_results!inner(team1_score, team2_score, winner_team, status), match_participants(user_id, team, left_at)"
    )
    .eq("match_results.status", "confirmed")
    .filter("metadata->>category", "eq", category)
    .limit(20000);
  if (matchError) throw new Error(`Gagal memuat pertandingan kualifikasi: ${matchError.message}`);

  // Kumpulkan pemain dari pertandingan kategori ini, lalu ambil profil publik.
  const userIds = new Set<string>();
  for (const match of qualificationMatches ?? []) {
    for (const participant of (match.match_participants ?? []) as Array<{
      user_id?: string | null;
      left_at?: string | null;
    }>) {
      if (participant?.user_id && !participant.left_at) userIds.add(participant.user_id);
    }
  }
  const userIdList = Array.from(userIds);
  const { data: players } = userIdList.length
    ? await data
        .from("public_players")
        .select(
          "user_id, display_name, full_name, avatar_url, province, city_name, self_assessed_level, current_rating"
        )
        .in("user_id", userIdList)
    : { data: [] as Array<Record<string, unknown>> };
  const playerById = new Map(
    (players ?? []).map((player) => [
      player.user_id as string,
      player as {
        user_id: string;
        display_name: string | null;
        full_name: string | null;
        avatar_url: string | null;
        province: string | null;
        city_name: string | null;
        self_assessed_level: string | null;
        current_rating: number | string | null;
      },
    ])
  );

  const qualification = buildGlobalStandings({
    category,
    doubles: category.includes("doubles"),
    matches: qualificationMatches ?? [],
    ratings: new Map(
      (players ?? []).map((player) => [
        player.user_id as string,
        player.current_rating as number | string | null,
      ])
    ),
  });

  const mapStanding = (
    entryId: string,
    row: {
      userIds: string[];
      position: number;
      played: number;
      won: number;
      lost: number;
      games_won: number;
      games_lost: number;
      game_diff: number;
      points: number;
      needs_tiebreak: boolean;
      rating: number | null;
    }
  ) => {
    const entryPlayers = row.userIds
      .map((userId) => playerById.get(userId))
      .filter((player): player is NonNullable<typeof player> => Boolean(player));
    const names = entryPlayers
      .map((player) => player.display_name || player.full_name)
      .filter((value): value is string => Boolean(value));
    const first = entryPlayers[0];
    return {
      entryId,
      name: names.join(" & ") || "Peserta",
      avatarUrl: first?.avatar_url ?? null,
      province: first?.province ?? null,
      cityName: first?.city_name ?? null,
      points: Number(row.points ?? 0),
      wins: Number(row.won ?? 0),
      losses: Number(row.lost ?? 0),
      matchesPlayed: Number(row.played ?? 0),
      gamesFor: Number(row.games_won ?? 0),
      gamesAgainst: Number(row.games_lost ?? 0),
      gameDiff: Number(row.game_diff ?? 0),
      rank: Number(row.position ?? 0),
      needsTiebreak: Boolean(row.needs_tiebreak),
      level: leagueClassOfRating(row.rating),
      rating: row.rating,
    };
  };

  return {
    league: {
      id: league.id,
      name: league.name,
      category: league.category ?? category,
      season: league.season ?? "",
      start_date: league.start_date,
      end_date: league.end_date,
      status: league.status,
      max_participants: league.max_participants,
    },
    participants: qualification.map((row) => ({
      entryId: row.entryId,
      userId: row.userIds[0] ?? row.entryId,
      name:
        row.userIds
          .map((userId) => playerById.get(userId)?.display_name || playerById.get(userId)?.full_name)
          .filter((value): value is string => Boolean(value))
          .join(" & ") || "Pemain MATCHPOIN",
      avatarUrl: playerById.get(row.userIds[0] ?? "")?.avatar_url ?? null,
      province: playerById.get(row.userIds[0] ?? "")?.province ?? null,
      cityName: playerById.get(row.userIds[0] ?? "")?.city_name ?? null,
      joinedAt: null,
      rating: row.rating,
    })),
    standings: qualification.map((row) =>
      mapStanding(row.entryId, {
        userIds: row.userIds,
        position: row.rank,
        played: row.played,
        won: row.wins,
        lost: row.losses,
        games_won: row.gamesFor,
        games_lost: row.gamesAgainst,
        game_diff: row.gameDiff,
        points: 0,
        needs_tiebreak: false,
        rating: row.rating,
      })
    ),
  };
}

export async function getMatchResultContext(userId: string, matchId: string) {
  const admin = createAdminClient();
  if (!admin) throw new Error("Supabase service role is not configured.");
  const { data: match, error } = await admin
    .from("matches")
    .select("id, title, organizer_id, status, match_date, start_time, metadata")
    .eq("id", matchId)
    .maybeSingle();
  if (error) throw new Error(`Gagal memuat pertandingan: ${error.message}`);
  if (!match) return null;

  const { data: participant } = await admin
    .from("match_participants")
    .select("team")
    .eq("match_id", matchId)
    .eq("user_id", userId)
    .is("left_at", null)
    .maybeSingle();
  if (!participant) return null;

  const metadata =
    match.metadata && typeof match.metadata === "object" && !Array.isArray(match.metadata)
      ? (match.metadata as Record<string, unknown>)
      : {};
  const startTime = String(match.start_time ?? "");
  return {
    id: match.id,
    title: match.title,
    status: match.status,
    matchDate: match.match_date,
    startTime: startTime.length === 5 ? `${startTime}:00` : startTime,
    raceToScore: Number(metadata.race_to ?? 6),
    isOrganizer: match.organizer_id === userId,
    viewerTeam: participant.team === 2 ? 2 : 1,
  };
}
