import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { resolveCommunityLogoUrl } from "@/lib/community/logo";
import { SITE_URL } from "@/lib/site-config";
import { logError, toUserMessage } from "@/lib/errors";
import { syncMatchChatMembers } from "@/lib/services/chat-service";
import { ensurePlayerRecords } from "@/lib/services/player-sync";
import {
  addMinutesToTime,
  timeToMinutes,
  toPlatformIsoString,
  todayInPlatformTimeZone,
} from "@/lib/utils";
import {
  buildExplicitTeamRoster,
  buildFixedPairRoster,
  buildHostOnlyRoster,
  buildMatchRoster,
  MatchRosterError,
} from "@/lib/mysql/match-roster-core.mjs";
import { DUPLICATE_PLAYER_MESSAGE } from "@/lib/matches/lineup-core.mjs";
import { formatRatingValue } from "@/lib/players/player-name-core.mjs";
import {
  readGroupPhoto,
  withGroupPhoto,
  withoutGroupPhoto,
} from "@/lib/matches/group-photo-core.mjs";
import {
  publicMatchGroupPhotoUrl,
  removeMatchGroupPhotoObject,
  uploadMatchGroupPhoto,
} from "@/lib/storage/supabase";
import {
  buildMatchDates,
  matchesGender,
  validateHostMatchOptions,
  type HostMatchOptions,
} from "@/lib/matches/host-match-core.mjs";
import {
  MATCH_TITLE_MAX,
  MATCH_TITLE_MIN,
  isEditableMatchStatus,
  normalizeSettingsRatingRange,
  normalizeSettingsSchedule,
  resolveSettingsCapacity,
} from "@/lib/matches/match-settings-core.mjs";
import {
  DEFAULT_COURT_SWITCH_AT,
  DEFAULT_RACE_TO_SCORE,
  MATCH_CATEGORY_LABELS,
  VALID_CATEGORIES,
  categoryForHostMatch,
  logicalMaxPlayers,
  maxParticipantRows,
  type CreateOpenMatchInput,
  type MatchCategory,
  type MatchParticipantInfo,
  type MatchStatus,
  type MatchType,
  type OpenMatchDetail,
  type UmpirePreference,
} from "@/lib/matches/constants";
import { MPR_MAX_RATING, MPR_STARTING_RATING } from "@/lib/rating/mpr-core.mjs";
import {
  notifyChallengeExpired,
  notifyMatchChallenge,
} from "@/lib/notifications/notification-service";
import {
  MAX_ACTIVE_CHALLENGES,
  matchStartInstant,
  normalizeRatingRange,
} from "@/lib/matches/challenge-core.mjs";
import { filterAvailableListing, filterSeedMatches } from "@/lib/matches/listing-core.mjs";
import { notifyChallengeViaWhatsapp } from "@/lib/notifications/whatsapp-service";
import {
  buildChallengeMessage,
  LEAGUE_WHATSAPP_GROUP_URL,
} from "@/lib/notifications/whatsapp-core.mjs";

export * from "@/lib/matches/constants";

const VALID_STATUSES: MatchStatus[] = [
  "open",
  "full",
  "in_progress",
  "pending",
  "confirmed",
  "disputed",
  "rejected",
  "completed",
  "cancelled",
  "expired",
  "declined",
];

/**
 * Batas aman jumlah pemain Open Match setelah dibuat. Slot awal di wizard
 * tidak dibatasi angka ini; batas ini hanya mencegah nilai kapasitas tak wajar
 * saat host mengubahnya dari halaman pertandingan.
 *
 * Disamakan dengan constraint DB `matches_max_players_check` (max_players 2–16)
 * supaya penolakan terjadi di aplikasi dengan pesan yang ramah, bukan error
 * constraint violation dari database (audit 2026-12, C-6).
 */
const MAX_OPEN_MATCH_CAPACITY = 16;

/** Batas pasangan tetap (Fix Partner) yang boleh dikunci host, sama seperti wizard. */
const MAX_FIXED_PAIRS = 8;

/**
 * Jeda minimum antar sapuan ajakan sparring kedaluwarsa dari jalur baca.
 * Cron tetap menyapu sesuai jadwal lewat `syncExpiredChallenges(limit, { force: true })`.
 */
const EXPIRE_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
let lastExpireSweepAt = 0;

/**
 * Cek apakah dua pemain sudah pernah bertanding dalam match yang Completed.
 * Digunakan untuk anti-rematch dalam liga.
 */
export async function hasPlayedBefore(
  supabase: ReturnType<typeof createClient>,
  userIdA: string,
  userIdB: string
): Promise<boolean> {
  const { data: results } = await supabase
    .from("match_results")
    .select("match_id")
    .eq("status", "confirmed");

  if (!results || results.length === 0) return false;

  const matchIds = results.map((r) => r.match_id);
  const { data: participants } = await supabase
    .from("match_participants")
    .select("match_id, user_id")
    .in("match_id", matchIds);

  if (!participants) return false;

  const matchPlayerSets: Record<string, string[]> = {};
  for (const p of participants) {
    if (!matchPlayerSets[p.match_id]) matchPlayerSets[p.match_id] = [];
    matchPlayerSets[p.match_id].push(p.user_id);
  }

  const matchIdList = Object.keys(matchPlayerSets);
  for (let i = 0; i < matchIdList.length; i++) {
    const players = matchPlayerSets[matchIdList[i]];
    if (players.includes(userIdA) && players.includes(userIdB)) return true;
  }

  return false;
}

type LeaguePairingRow = {
  match_participants?: { user_id: string; team: number | null }[] | null;
};

/**
 * Liga: peringatan (bukan larangan) bila pasangan sparring sudah pernah bertemu.
 *
 * Pembuatan jadwal tetap dilanjutkan; fungsi ini hanya mengembalikan pesan
 * peringatan yang disimpan ke metadata pertandingan agar dapat ditampilkan di
 * halaman detail. Pemain bebas bermain dengan siapa pun, termasuk sparring yang
 * sama.
 *
 * Daftar pertandingan dibaca dengan service role bila tersedia: jadwal liga
 * bersifat privat, sehingga RLS bisa menyembunyikan jadwal yang dibuat admin
 * lain.
 */
async function leaguePairingWarning(
  supabase: ReturnType<typeof createClient>,
  tournamentId: string,
  participants: RosterParticipant[]
): Promise<string | null> {
  const sideOne = participants.filter((p) => p.team === 1).map((p) => p.userId);
  const sideTwo = participants.filter((p) => p.team === 2).map((p) => p.userId);
  if (sideOne.length === 0 || sideTwo.length === 0) return null;

  const reader = createAdminClient() ?? supabase;
  const { data: rows, error } = await reader
    .from("matches")
    .select("id, status, match_participants(user_id, team)")
    .eq("tournament_id", tournamentId)
    .neq("status", "cancelled");

  if (error) {
    logError("match.league.pairings", error, { tournamentId });
    throw new Error("Jadwal turnamen tidak dapat diperiksa. Coba lagi.");
  }

  // Sparring yang sudah pernah dipertemukan, per pemain (dua arah).
  const metOpponents = new Map<string, Set<string>>();
  const remember = (a: string, b: string) => {
    if (a === b) return;
    if (!metOpponents.has(a)) metOpponents.set(a, new Set());
    metOpponents.get(a)!.add(b);
  };

  for (const row of (rows ?? []) as LeaguePairingRow[]) {
    const members = row.match_participants ?? [];
    const first = members.filter((member) => (member.team ?? 1) !== 2).map((member) => member.user_id);
    const second = members.filter((member) => member.team === 2).map((member) => member.user_id);
    for (const a of first) {
      for (const b of second) {
        remember(a, b);
        remember(b, a);
      }
    }
  }

  const clash = sideOne
    .flatMap((a) => sideTwo.map((b) => [a, b] as const))
    .find(([a, b]) => metOpponents.get(a)?.has(b));
  if (!clash) return null;

  const [playerA, playerB] = clash;
  const profiles = await getProfilesForUsers([playerA, playerB]);
  const nameOf = (id: string) => profiles.get(id)?.full_name || "Pemain";
  return (
    `${nameOf(playerA)} dan ${nameOf(playerB)} sudah pernah dipertemukan di turnamen ini. ` +
    "Pertandingan tetap boleh dibuat; ini hanya pengingat agar jadwal tidak terulang tanpa sengaja."
  );
}

type MatchMetadata = {
  category?: string;
  umpire_option?: string;
  umpire_name?: string | null;
  min_rating?: number;
  max_rating?: number;
  level?: string;
  court_name?: string | null;
  court_province?: string | null;
  court_city?: string | null;
  court_address?: string | null;
  manual_court?: boolean;
  court_tbd?: boolean;
  meet_fee_per_player?: number | null;
  end_time?: string | null;
  open_slots?: number | null;
  [key: string]: unknown;
};

type ParticipantMetadata = {
  status?: string;
  [key: string]: unknown;
};

function asMetadata(value: unknown): MatchMetadata {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as MatchMetadata) : {};
}

function asParticipantMetadata(value: unknown): ParticipantMetadata {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as ParticipantMetadata) : {};
}

/**
 * A participant row still counts towards the match roster while it is
 * confirmed, awaiting approval, or invited.
 */
function isActiveParticipantStatus(status: string | undefined): boolean {
  return status === "confirmed" || status === "pending" || status === "invited";
}

function normalizeCategory(category: string): MatchCategory {
  return VALID_CATEGORIES.includes(category as MatchCategory)
    ? (category as MatchCategory)
    : "mens_singles";
}

function normalizeStatus(status: string | null | undefined): MatchStatus {
  return VALID_STATUSES.includes(status as MatchStatus) ? (status as MatchStatus) : "open";
}

/**
 * Kapasitas pemain inti sebuah pertandingan.
 *
 * Pertandingan Phase 2 menyimpan `match_kind` (single/double/coaching) di
 * kolomnya sendiri, sedangkan data lama hanya punya `metadata.category`.
 * Sesi coaching hanya memuat 1 pemain.
 */
function logicalPlayerCap(
  meta: MatchMetadata,
  category: MatchCategory,
  matchKind?: string | null
): number {
  const kind = matchKind ?? (typeof meta.match_kind === "string" ? meta.match_kind : null);
  if (kind === "coaching") return 1;
  if (kind === "double") return 4;
  return logicalMaxPlayers(category);
}

/**
 * Kapasitas nyata sebuah pertandingan.
 *
 * Slot yang dibuka host tidak lagi dipotong jumlah pemain inti: host boleh
 * membuka slot tambahan untuk rotasi mexicano. `max_players` yang tersimpan
 * saat pembuatan sudah memuat kapasitas itu; data lama kembali ke kapasitas
 * kategori.
 */
function capacityForMatch(maxPlayers: unknown, logicalPlayers: number): number {
  const stored = Number(maxPlayers);
  if (Number.isFinite(stored) && stored >= 1) return Math.floor(stored);
  return Math.max(logicalPlayers, 1);
}

interface RosterParticipant {
  userId: string;
  team: 1 | 2;
  isOrganizer: boolean;
  role: string;
}

interface BuiltRoster {
  category: MatchCategory;
  matchType: MatchType;
  isPrivate: boolean;
  maxPlayers: number;
  currentPlayers: number;
  status: "open" | "full";
  participants: RosterParticipant[];
  playerIdsToVerify: string[];
}

function assertCategoryGender(
  category: MatchCategory,
  participants: RosterParticipant[],
  genderById: Map<string, string | null>,
  strict: boolean
): void {
  const genderOf = (userId: string): string | null => genderById.get(userId) ?? null;
  const requireGender = (userId: string): string | null => {
    const gender = genderOf(userId);
    if (!gender && strict) {
      throw new Error("Lengkapi jenis kelamin pemain di profil sebelum membuat pertandingan kategori ini.");
    }
    return gender;
  };

  if (category === "mixed_doubles") {
    const teams: Record<1 | 2, string[]> = { 1: [], 2: [] };
    for (const participant of participants) {
      teams[participant.team].push(participant.userId);
    }
    for (const team of [1, 2] as const) {
      const members = teams[team];
      if (members.length !== 2) continue;
      const genders = members.map(genderOf);
      if (genders.some((gender) => !gender)) {
        throw new Error("Lengkapi jenis kelamin kedua pemain untuk kategori ganda campuran.");
      }
      if (genders.includes("male") && genders.includes("female")) continue;
      throw new Error("Setiap tim ganda campuran wajib terdiri dari 1 pemain putra dan 1 pemain putri.");
    }
    return;
  }

  const requiredGender = category.startsWith("mens_")
    ? "male"
    : category.startsWith("womens_")
    ? "female"
    : null;
  if (!requiredGender) return;

  for (const participant of participants) {
    const gender = requireGender(participant.userId);
    if (gender && gender !== requiredGender) {
      throw new Error(
        requiredGender === "male"
          ? "Kategori putra hanya dapat diisi pemain putra."
          : "Kategori putri hanya dapat diisi pemain putri."
      );
    }
  }
}

async function getProfilesForUsers(userIds: string[]) {
  const supabase = createClient();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  const profileMap = new Map<
    string,
    { full_name: string | null; avatar_url: string | null; gender: string | null; rating: number; total_exp: number }
  >();
  if (unique.length === 0) return profileMap;

  // Single batched lookup for every card: `public_players` is a view that joins
  // users + player_profiles + player_ratings, so one query returns name, avatar
  // and rating for all organizers/participants. No per-card query (no N+1).
  const { data: publicRows, error: publicError } = await supabase
    .from("public_players")
    .select("user_id, full_name, display_name, avatar_url, current_rating, total_exp")
    .in("user_id", unique);

  // Sebelum migration 00073 kolom `total_exp` belum ada di view: ulangi tanpa
  // kolom tersebut (EXP dianggap 0) supaya halaman match tetap tampil.
  const expMissing = Boolean(publicError?.message?.includes("total_exp"));
  const rows = expMissing
    ? (
        await supabase
          .from("public_players")
          .select("user_id, full_name, display_name, avatar_url, current_rating")
          .in("user_id", unique)
      ).data ?? []
    : publicRows ?? [];

  rows.forEach((row) => {
    profileMap.set(row.user_id, {
      full_name: row.full_name ?? row.display_name ?? "Pemain",
      avatar_url: row.avatar_url ?? null,
      gender: null,
      rating: Number(row.current_rating ?? MPR_STARTING_RATING),
      total_exp: Number((row as { total_exp?: number | string | null }).total_exp ?? 0),
    });
  });

  // Players who keep their profile private are not in the public view. Fill
  // those few ids with one extra batched query so names still resolve.
  const missing = unique.filter((id) => !profileMap.has(id));
  if (missing.length > 0) {
    // Private profiles (and admins, who are hidden from the public view) are
    // not readable by anonymous clients. Resolve their display names through
    // the server admin reader so an organizer/host is never shown as "Pemain".
    const reader = createAdminClient() ?? supabase;
    const [{ data: usersData }, { data: ratings }, { data: expRows }] = await Promise.all([
      reader.from("users").select("id, full_name, avatar_url").in("id", missing),
      reader.from("player_ratings").select("user_id, current_rating").in("user_id", missing),
      reader.from("player_exp").select("user_id, total_exp").in("user_id", missing),
    ]);
    const ratingMap = new Map<string, number>();
    (ratings ?? []).forEach((r) => ratingMap.set(r.user_id, Number(r.current_rating ?? MPR_STARTING_RATING)));
    const expMap = new Map<string, number>();
    (expRows ?? []).forEach((e) => expMap.set(e.user_id, Number(e.total_exp ?? 0)));
    (usersData ?? []).forEach((u) => {
      profileMap.set(u.id, {
        full_name: u.full_name ?? "Pemain",
        avatar_url: u.avatar_url ?? null,
        gender: null,
        rating: ratingMap.get(u.id) ?? MPR_STARTING_RATING,
        total_exp: expMap.get(u.id) ?? 0,
      });
    });
  }

  return profileMap;
}

/**
 * Memvalidasi komunitas yang dipasang pada pertandingan.
 *
 * Hanya host komunitas yang boleh memasangnya: pemilik (`communities.admin_id`)
 * atau host tambahan (`community_hosts`). Menjadi anggota biasa tidak cukup —
 * pertandingan komunitas tampil di halaman komunitas, jadi hanya pengelolanya
 * yang boleh mewakilinya. Mengembalikan `null` bila tidak ada komunitas diminta.
 */
async function resolveMatchCommunityId(
  supabase: ReturnType<typeof createClient>,
  userId: string,
  communityId: string | null | undefined
): Promise<string | null> {
  const id = (communityId ?? "").trim();
  if (!id) return null;

  const { data: community, error } = await supabase
    .from("communities")
    .select("id, admin_id")
    .eq("id", id)
    .maybeSingle();

  if (error) throw new Error("Data komunitas tidak dapat dibaca.");
  if (!community) throw new Error("Komunitas tidak ditemukan.");
  if (community.admin_id === userId) return community.id;

  const { data: hostRow, error: hostError } = await supabase
    .from("community_hosts")
    .select("user_id")
    .eq("community_id", id)
    .eq("user_id", userId)
    .maybeSingle();

  if (hostError) throw new Error("Data komunitas tidak dapat dibaca.");
  if (!hostRow) {
    throw new Error(
      "Hanya host komunitas yang dapat memasang komunitas pada pertandingan."
    );
  }
  return community.id;
}

/**
 * Batas ajakan sparring aktif per pemain (lihat MAX_ACTIVE_CHALLENGES).
 * Ajakan sparring yang jadwalnya sudah lewat tidak dihitung karena akan
 * kedaluwarsa otomatis.
 */
async function assertChallengeQuota(
  supabase: ReturnType<typeof createClient>,
  userId: string
): Promise<void> {
  const { count, error } = await supabase
    .from("matches")
    .select("id", { count: "exact", head: true })
    .eq("organizer_id", userId)
    .eq("is_challenge", true)
    .in("status", ["open", "full"])
    .gte("match_date", todayInPlatformTimeZone());

  if (error) {
    logError("match.challenge.quota", error, { userId });
    return;
  }
  if ((count ?? 0) >= MAX_ACTIVE_CHALLENGES) {
    throw new Error(
      `Maksimal ${MAX_ACTIVE_CHALLENGES} ajakan sparring aktif. ` +
        "Selesaikan atau batalkan ajakan sparring yang ada terlebih dahulu."
    );
  }
}

/**
 * Menormalkan daftar pasangan tetap dari payload klien. Pasangan yang tidak
 * valid (kurang dari dua pemain, pemain sama, atau id kosong) dibuang di sini;
 * aturan lengkap (duplikasi lintas pasangan, posisi host) divalidasi oleh
 * `buildFixedPairRoster`.
 */
function normalizeFixedPartnerPairs(value: unknown): string[][] {
  if (!Array.isArray(value)) return [];
  const pairs: string[][] = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const a = typeof entry[0] === "string" ? entry[0].trim() : "";
    const b = typeof entry[1] === "string" ? entry[1].trim() : "";
    if (!a || !b || a === b) continue;
    pairs.push([a, b]);
  }
  return pairs;
}

/** Daftar pasangan tetap yang tersimpan di metadata; null bila tidak ada. */
function normalizeStoredFixedPairs(value: unknown): string[][] | null {
  const pairs = normalizeFixedPartnerPairs(value);
  return pairs.length > 0 ? pairs : null;
}

/**
 * Creates a new Open Match in Supabase. Must be called from a server context.
 */
export async function createOpenMatch(
  userId: string,
  input: CreateOpenMatchInput
): Promise<string> {
  const supabase = createClient();

  const { data: auth } = await supabase.auth.getUser();
  const organizer = auth.user;
  if (!organizer) throw new Error("Sesi Anda berakhir. Masuk kembali.");

  await ensurePlayerRecords(organizer.id, organizer.email ?? "", organizer.user_metadata?.full_name);

  const title = (input.title ?? "").trim();
  if (title.length < 3) throw new Error("Judul pertandingan minimal 3 karakter.");
  if (title.length > 100) throw new Error("Judul pertandingan maksimal 100 karakter.");
  if (!VALID_CATEGORIES.includes(input.category)) {
    throw new Error("Kategori pertandingan tidak valid.");
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.matchDate ?? "")) {
    throw new Error("Tanggal pertandingan tidak valid.");
  }
  const startTime = (input.startTime ?? "").length === 5 ? `${input.startTime}:00` : input.startTime ?? "";
  if (!/^\d{2}:\d{2}:\d{2}$/.test(startTime)) {
    throw new Error("Jam mulai tidak valid.");
  }

  // The host form now submits an end time. Older clients may still send only a
  // duration, so derive the missing side and always persist both values.
  const endTimeInput =
    (input.endTime ?? "").length === 5 ? `${input.endTime}:00` : (input.endTime ?? "").trim();
  let duration: number;
  let endTime: string;
  if (endTimeInput) {
    if (!/^\d{2}:\d{2}:\d{2}$/.test(endTimeInput)) {
      throw new Error("Jam selesai tidak valid.");
    }
    const startMinutes = timeToMinutes(startTime);
    const endMinutes = timeToMinutes(endTimeInput);
    if (startMinutes === null || endMinutes === null) {
      throw new Error("Jam pertandingan tidak valid.");
    }
    if (endMinutes <= startMinutes) {
      throw new Error("Jam selesai harus setelah jam mulai.");
    }
    duration = endMinutes - startMinutes;
    if (duration > 12 * 60) {
      throw new Error("Durasi pertandingan maksimal 12 jam.");
    }
    endTime = endTimeInput;
  } else {
    duration = Number(input.durationMinutes ?? 60);
    if (!Number.isFinite(duration) || duration < 30 || duration > 300) {
      throw new Error("Durasi pertandingan harus antara 30 sampai 300 menit.");
    }
    endTime = `${addMinutesToTime(startTime, duration)}:00`;
  }

  const startsAt = toPlatformIsoString(input.matchDate, startTime);
  if (!startsAt) throw new Error("Jadwal pertandingan tidak valid.");
  if (new Date(startsAt).getTime() < Date.now()) {
    throw new Error("Jadwal pertandingan harus di waktu yang akan datang.");
  }
  if (input.matchDate < todayInPlatformTimeZone()) {
    throw new Error("Tanggal pertandingan tidak boleh di masa lalu.");
  }

  const manualCourtName = (input.courtName ?? "").trim();
  const manualProvince = (input.province ?? "").trim();
  const manualCity = (input.cityName ?? "").trim();
  const courtTbd = input.courtTbd === true;
  // Biaya pertemuan per pemain (rupiah). Nilai tidak valid/samar diabaikan
  // supaya pertandingan tanpa biaya tetap bisa dibuat.
  const meetFeePerPlayer =
    typeof input.meetFeePerPlayer === "number" &&
    Number.isInteger(input.meetFeePerPlayer) &&
    input.meetFeePerPlayer >= 0
      ? input.meetFeePerPlayer
      : null;
  let resolvedCourtId: string | null = input.courtId ?? null;

  if (resolvedCourtId) {
    const { data: court } = await supabase
      .from("tennis_courts")
      .select("id, status")
      .eq("id", resolvedCourtId)
      .maybeSingle();

    if (!court) throw new Error("Lapangan tidak ditemukan.");
    if (court.status !== "available") throw new Error("Lapangan sedang tidak tersedia.");
  } else {
    if (!courtTbd && manualCourtName.length < 2) {
      throw new Error("Nama lapangan minimal 2 karakter.");
    }
    if (!manualProvince) {
      throw new Error("Provinsi lapangan wajib dipilih.");
    }
    if (!manualCity) {
      throw new Error("Kota/Kabupaten lapangan wajib dipilih.");
    }
  }

  const tournamentId = (input.tournamentId ?? "").trim() || null;
  const communityId = await resolveMatchCommunityId(supabase, userId, input.communityId);
  const ratingRange = normalizeRatingRange(input.minRating, input.maxRating);
  const inviteOpponent = input.inviteOpponent === true;

  // Mode Fix Partner: host mengunci beberapa pasangan pemain sejak pembuatan.
  // Hanya berlaku untuk ganda di luar turnamen dan bukan ajakan sparring.
  const fixedPartnerPairs = normalizeFixedPartnerPairs(input.fixedPartnerPairs);
  const usesFixedPairs =
    fixedPartnerPairs.length > 0 &&
    !inviteOpponent &&
    !tournamentId &&
    (input.matchKind ?? (input.category.includes("doubles") ? "double" : "single")) === "double";
  const lockedPairIds = new Set<string>();
  for (const pair of fixedPartnerPairs) {
    for (const id of pair) lockedPairIds.add(id);
  }
  const hostPlaysForPairs = (input.hostRole ?? "host_and_play") !== "host_only";
  const lockedPlayerCount = usesFixedPairs
    ? Math.max(
        0,
        lockedPairIds.size - (hostPlaysForPairs && lockedPairIds.has(userId) ? 1 : 0)
      )
    : 0;

  // Phase 2: pilihan host (jenis, gender, peran host, "Carikan Sparring").
  // Divalidasi di modul murni supaya aturannya bisa diuji tanpa database.
  // Form lama tidak mengirim `matchKind`, jadi jenisnya diturunkan dari kategori
  // agar perilaku form yang sudah ada tidak berubah.
  let hostOptions: HostMatchOptions;
  try {
    hostOptions = validateHostMatchOptions({
      matchKind:
        input.matchKind ?? (input.category.includes("doubles") ? "double" : "single"),
      gender: input.gender,
      hostRole: input.hostRole,
      format: input.format,
      fixedPartner: input.fixedPartner === true && !usesFixedPairs,
      lockedPlayerCount,
      minRating: input.minRating,
      maxRating: input.maxRating,
      openSlots: input.openSlots,
      isPrivate: input.matchType === "private",
      matchFinder: input.matchFinder,
      repeat: input.repeat,
    });
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Pilihan pertandingan tidak valid."
    );
  }
  // Privasi berasal dari input asli (bukan `isPrivate` pada modul aturan, yang
  // hanya menyalin matchType) agar pertandingan privat tidak tampil di daftar
  // terbuka.
  const isPrivateMatch =
    input.isPrivate === true || (input.isPrivate === undefined && input.matchType === "private");
  const hostRole = hostOptions.hostRole;
  const matchKind = hostOptions.matchKind;
  // Sesi coaching belum dirilis ("Segera Hadir"); semua jalur pembuatan
  // pertandingan ditolak di sini agar tidak ada match coaching tersimpan.
  if (matchKind === "coaching") {
    throw new Error("Sesi coaching segera hadir.");
  }
  if (inviteOpponent && hostRole === "host_only") {
    throw new Error("Ajakan sparring pribadi mengharuskan host ikut bermain.");
  }
  if (inviteOpponent && tournamentId) {
    throw new Error("Ajakan sparring tidak dapat dibuat di dalam turnamen.");
  }
  const explicitTeam1 = Array.isArray(input.team1UserIds)
    ? input.team1UserIds.filter((id): id is string => Boolean(id))
    : [];
  const explicitTeam2 = Array.isArray(input.team2UserIds)
    ? input.team2UserIds.filter((id): id is string => Boolean(id))
    : [];

  let roster: BuiltRoster;
  try {
    if (usesFixedPairs) {
      // Mode Fix Partner: seluruh pasangan dikunci sejak pembuatan; sisa slot
      // tetap terbuka untuk pemain tanpa pasangan.
      roster = buildFixedPairRoster({
        category: input.category,
        organizerId: userId,
        hostRole,
        pairs: fixedPartnerPairs,
      }) as BuiltRoster;
    } else if (explicitTeam1.length > 0 || explicitTeam2.length > 0) {
      roster = buildExplicitTeamRoster({
        category: input.category,
        team1UserIds: explicitTeam1,
        team2UserIds: explicitTeam2,
      }) as BuiltRoster;
    } else if (hostRole === "host_only") {
      // Host hanya mengelola: seluruh slot pemain terbuka dan diisi pemain lain.
      roster = buildHostOnlyRoster({
        category: input.category,
        matchType: "open",
      }) as BuiltRoster;
    } else {
      const isDoublesCategory = input.category.includes("doubles");
      const wantsOpenSingles = !isDoublesCategory && input.matchType === "open";
      const usesFixedPartner =
        input.fixedPartner === true &&
        matchKind === "double" &&
        hostRole === "host_and_play" &&
        !inviteOpponent;
      if (usesFixedPartner && !(input.partnerUserId ?? "").trim()) {
        throw new Error("Pilih partner tetap untuk mode Fix Partner.");
      }
      if (!isDoublesCategory && !wantsOpenSingles && !(input.opponentUserId ?? "").trim()) {
        throw new MatchRosterError("Pilih sparring untuk pertandingan tunggal (1 vs 1).");
      }
      roster = buildMatchRoster({
        category: input.category,
        matchType: input.matchType,
        organizerId: userId,
        partnerUserId: input.partnerUserId,
        opponentUserId: input.opponentUserId,
        opponentPartnerUserId: input.opponentPartnerUserId,
        // Open Match ganda boleh mengunci partner host, tetapi pemain lawan
        // tetap diisi lewat permohonan slot.
        allowOpenPartner: usesFixedPartner,
      }) as BuiltRoster;
    }
  } catch (error) {
    throw new Error(
      error instanceof Error ? error.message : "Susunan pemain pertandingan tidak valid."
    );
  }

  const matchType = roster.matchType;
  const remainingSlots = Math.max(0, roster.maxPlayers - roster.currentPlayers);
  let openSlots: number | null = null;
  if (matchType === "open") {
    if (usesFixedPairs) {
      // Slot terbuka untuk pemain tanpa pasangan; host boleh menutup seluruh
      // slot bila semua pemain sudah dikunci berpasangan.
      openSlots = Math.max(hostOptions.openSlots, remainingSlots);
      if (openSlots <= 0) openSlots = null;
    } else if (remainingSlots > 0) {
      // Host menentukan jumlah slot yang dibuka; tidak lagi dipotong kapasitas
      // inti supaya pemain tambahan bisa ikut rotasi (mexicano).
      openSlots = Math.max(hostOptions.openSlots, remainingSlots);
    }
  }
  // Kapasitas pertandingan mengikuti slot yang benar-benar dibuka.
  const capacity = openSlots ? roster.currentPlayers + openSlots : roster.maxPlayers;
  const fixedPairsFull = usesFixedPairs && !openSlots && roster.currentPlayers >= capacity;
  const playerIds = Array.from(new Set(roster.participants.map((participant) => participant.userId)));
  const referencedPlayers = playerIds.filter((id) => id !== userId);

  // Pemain yang dipilih harus punya profil MATCHPOIN — berlaku untuk pertandingan
  // biasa maupun pertandingan turnamen. Tidak ada lagi syarat "sudah terdaftar
  // di turnamen": klasemen turnamen bersifat global dari semua hasil pertandingan.
  if (referencedPlayers.length > 0) {
    const { data: foundProfiles } = await supabase
      .from("player_profiles")
      .select("user_id")
      .in("user_id", referencedPlayers);

    const found = new Set((foundProfiles ?? []).map((profile) => profile.user_id));
    for (const id of referencedPlayers) {
      if (!found.has(id)) {
        throw new Error("Pemain yang dipilih tidak ditemukan.");
      }
    }
  }

  let rematchWarning: string | null = null;
  if (tournamentId) {
    const { data: tournament, error: tournamentError } = await supabase
      .from("tournaments")
      .select("id, name, category, is_league")
      .eq("id", tournamentId)
      .maybeSingle();

    if (tournamentError) {
      throw new Error("Data turnamen tidak dapat dibaca. Pastikan migrasi turnamen sudah dijalankan.");
    }
    if (!tournament || tournament.is_league !== true) {
      throw new Error("Turnamen tidak ditemukan.");
    }
    if (tournament.category && tournament.category !== input.category) {
      throw new Error("Kategori pertandingan tidak sesuai dengan kategori turnamen.");
    }

    // Aturan gender hanya berlaku di turnamen/liga. Pertandingan umum di luar
    // turnamen bebas: host yang mengatur, termasuk cewek vs cowok.
    const { data: genderRows } = await supabase
      .from("users")
      .select("id, gender")
      .in("id", playerIds);
    const genderById = new Map<string, string | null>(
      (genderRows ?? []).map((row) => [row.id, row.gender ?? null])
    );
    assertCategoryGender(input.category, roster.participants, genderById, true);

    // Liga: beri peringatan (tidak memblokir) bila pasangan sudah bertemu.
    rematchWarning = await leaguePairingWarning(supabase, tournamentId, roster.participants);
  }

  const isChallenge = inviteOpponent;
  const challengeOpponentIds = isChallenge ? referencedPlayers : [];
  if (isChallenge) {
    // Ajakan sparring berlaku untuk tunggal (1 sparring) maupun ganda (partner host +
    // 2 pemain sparring). Jumlah pemain sudah divalidasi roster; di sini dipastikan
    // tidak ada yang kosong dan tidak ada yang menunjuk diri sendiri.
    if (challengeOpponentIds.length === 0) {
      throw new Error("Pilih pemain yang ingin Anda ajak sparring.");
    }
    if (challengeOpponentIds.includes(userId)) {
      throw new Error("Anda tidak dapat mengajak sparring diri sendiri.");
    }
    await assertChallengeQuota(supabase, userId);
    // Tidak ada batas bermain dengan pemain yang sama dalam 7 hari terakhir.
  }

  const organizerPair = fixedPartnerPairs.find((pair) => pair.includes(userId));
  const fixedPartnerUserId = organizerPair
    ? organizerPair.find((id) => id !== userId) ?? null
    : null;

  const metadata: MatchMetadata = {
    category: input.category,
    match_type: matchType,
    tournament_id: tournamentId,
    umpire_option: input.umpireOption,
    umpire_name: input.umpireName || null,
    min_rating: ratingRange.min || input.minRating || 0,
    max_rating: ratingRange.max || input.maxRating || MPR_MAX_RATING,
    level: input.level ?? "all",
    reclub_link: input.reclubLink || null,
    end_time: endTime,
    open_slots: openSlots,
    race_to: input.raceToScore ?? DEFAULT_RACE_TO_SCORE,
    court_switch_at: input.courtSwitchAt ?? DEFAULT_COURT_SWITCH_AT,
    court_swapped: false,
    manual_court: !resolvedCourtId,
    court_tbd: courtTbd,
    court_name: courtTbd ? null : manualCourtName || null,
    court_province: manualProvince || null,
    court_city: manualCity || null,
    court_address:
      !courtTbd && manualCourtName
        ? [manualCourtName, manualCity, manualProvince].filter(Boolean).join(", ")
        : null,
    meet_fee_per_player: meetFeePerPlayer,
    // Phase 2: pilihan host disimpan juga di metadata supaya terbaca tanpa
    // perubahan skema dan mudah ditampilkan di kartu pertandingan.
    match_kind: matchKind,
    gender: hostOptions.gender,
    host_role: hostRole,
    format: hostOptions.format,
    fixed_partner_user_id: usesFixedPairs
      ? fixedPartnerUserId
      : input.fixedPartner === true && matchKind === "double" && hostRole === "host_and_play" && !inviteOpponent
        ? (input.partnerUserId ?? "").trim() || null
        : null,
    fixed_partner_pairs: usesFixedPairs ? fixedPartnerPairs : null,
    match_finder: hostOptions.matchFinder,
    repeat: hostOptions.repeat,
    rematch_warning: rematchWarning,
  };

  // Rangkaian pertandingan berulang: satu baris match_series untuk seluruh
  // pertemuan, lalu setiap pertemuan dibuat sebagai match sendiri.
  let seriesId = input.seriesId ?? null;
  const matchDates =
    hostOptions.repeat.occurrences > 1
      ? buildMatchDates(input.matchDate, hostOptions.repeat)
      : [input.matchDate];

  if (hostOptions.repeat.occurrences > 1 && !seriesId) {
    const { data: series, error: seriesError } = await supabase
      .from("match_series")
      .insert({
        organizer_id: userId,
        community_id: communityId,
        starts_on: input.matchDate,
        days_of_week: hostOptions.repeat.daysOfWeek,
        weekly: hostOptions.repeat.weekly,
        occurrences: hostOptions.repeat.occurrences,
      })
      .select("id")
      .single();

    if (seriesError || !series) {
      logError("match.series.create", seriesError, { userId });
      throw new Error("Jadwal berulang gagal disimpan. Coba lagi.");
    }
    seriesId = series.id;
  }

  const { data: matchData, error: matchError } = await supabase
    .from("matches")
    .insert({
      title,
      description: input.description?.trim() || null,
      court_id: resolvedCourtId,
      community_id: communityId,
      organizer_id: userId,
      match_date: input.matchDate,
      start_time: startTime,
      duration_minutes: duration,
      max_players: capacity,
      current_players: 0,
      status: isChallenge || openSlots ? "open" : fixedPairsFull ? "full" : roster.status,
      // Privasi terpisah dari tipe pertandingan: pertandingan host selalu
      // terbuka untuk pengajuan slot, tetapi dapat disembunyikan dari daftar
      // terbuka bila host memilih "Privat".
      is_private: isChallenge || isPrivateMatch || roster.isPrivate,
      tournament_id: tournamentId,
      is_league_challenge: Boolean(tournamentId),
      is_challenge: isChallenge,
      level: input.level ?? "all",
      match_kind: matchKind,
      gender: hostOptions.gender,
      host_role: hostRole,
      match_finder: hostOptions.matchFinder,
      series_id: seriesId,
      metadata,
    })
    .select("id")
    .single();

  if (matchError || !matchData) {
    logError("match.create", matchError, { userId, courtId: resolvedCourtId, courtName: manualCourtName || null });
    // 23503 = organizer has no public.users row (onboarding not completed).
    if (matchError?.code === "23503") {
      throw new Error("Profil pemain belum siap. Muat ulang halaman lalu coba lagi.");
    }
    throw new Error(toUserMessage(matchError, "Pertandingan gagal dibuat."));
  }

  const participantRows = roster.participants.map((participant) => {
    // Ajakan sparring: hanya pihak sparring (Team B) yang menunggu jawaban. Partner host
    // berada di tim yang sama dengan host sehingga langsung terkonfirmasi.
    const isInvited = isChallenge && participant.team === 2;
    return {
      match_id: matchData.id,
      user_id: participant.userId,
      is_organizer: participant.isOrganizer,
      team: participant.team,
      metadata: isInvited
        ? {
            status: "invited",
            role: participant.role,
            added_by: userId,
            invited_by: userId,
            invited_at: new Date().toISOString(),
          }
        : {
            status: "confirmed",
            role: participant.role,
            added_by: userId,
          },
      confirmed_at: isInvited ? null : new Date().toISOString(),
    };
  });

  const { error: participantError } = await supabase
    .from("match_participants")
    .insert(participantRows);

  if (participantError) {
    logError("match.create.participants", participantError, {
      matchId: matchData.id,
      userId,
      playerIds,
    });
    // Roll back the match so we never leave an orphaned match behind.
    await supabase.from("match_participants").delete().eq("match_id", matchData.id);
    await supabase.from("matches").delete().eq("id", matchData.id);
    // Trigger 00043 menolak pasangan sparring yang sudah pernah dipertemukan.
    if (
      participantError.code === "23505" &&
      /maksimal 1x/i.test(participantError.message ?? "")
    ) {
      throw new Error(
        "Setiap peserta hanya boleh bertemu sparring yang sama maksimal 1x. " +
          "Pasangan ini sudah pernah dijadwalkan di turnamen ini."
      );
    }
    throw new Error(toUserMessage(participantError, "Pertandingan gagal dibuat."));
  }

  await resyncPlayerCount(supabase, matchData.id);

  // Notifikasi WhatsApp ke sparring yang diajak. Pelengkap saja: kegagalan
  // gateway atau sparring tanpa nomor tidak boleh menggagalkan pembuatan match.
  await notifyChallengedOpponents({
    supabase,
    organizerId: userId,
    inviteeIds: referencedPlayers,
    matchId: matchData.id,
    title,
    matchDate: input.matchDate,
    startTime,
    courtName: manualCourtName || null,
    category: input.category,
  });

  if (isChallenge) {
    await Promise.all(
      challengeOpponentIds.map((opponentId) =>
        notifyMatchChallenge(userId, opponentId, matchData.id, title).catch((error) =>
          logError("match.challenge.notify", error, { matchId: matchData.id, opponentId })
        )
      )
    );
  }

  // Pertemuan berikutnya dari jadwal berulang. Match pertama sudah dibuat di
  // atas; sisanya dibuat dengan salinan pengaturan yang sama. Kegagalan salah
  // satu pertemuan tidak membatalkan pertemuan yang sudah tersimpan.
  const followUpDates = matchDates.filter((date) => date !== input.matchDate);
  if (followUpDates.length > 0) {
    await createSeriesOccurrences({
      supabase,
      organizerId: userId,
      base: {
        title,
        description: input.description?.trim() || null,
        courtId: resolvedCourtId,
        matchDate: input.matchDate,
        startTime,
        duration,
        maxPlayers: roster.maxPlayers,
        isPrivate: isPrivateMatch || roster.isPrivate,
        status: isChallenge ? "open" : roster.status,
        tournamentId,
        level: input.level ?? "all",
        matchKind,
        gender: hostOptions.gender,
        hostRole,
        matchFinder: hostOptions.matchFinder,
        seriesId,
        metadata,
        participants: roster.participants,
      },
      dates: followUpDates,
    });
  }

  return matchData.id;
}

/**
 * Membuat pertemuan lanjutan untuk jadwal berulang. Dipisah dari
 * `createOpenMatch` supaya alur utama tetap terbaca dan kegagalan satu
 * pertemuan hanya dicatat, bukan menggagalkan seluruh rangkaian.
 */
async function createSeriesOccurrences(input: {
  supabase: ReturnType<typeof createClient>;
  organizerId: string;
  base: {
    title: string;
    description: string | null;
    courtId: string | null;
    matchDate: string;
    startTime: string;
    duration: number;
    maxPlayers: number;
    isPrivate: boolean;
    status: MatchStatus;
    tournamentId: string | null;
    level: string;
    matchKind: string;
    gender: string;
    hostRole: string;
    matchFinder: boolean;
    seriesId: string | null;
    metadata: MatchMetadata;
    participants: RosterParticipant[];
  };
  dates: string[];
}): Promise<void> {
  for (const date of input.dates) {
    const { data, error } = await input.supabase
      .from("matches")
      .insert({
        title: input.base.title,
        description: input.base.description,
        court_id: input.base.courtId,
        organizer_id: input.organizerId,
        match_date: date,
        start_time: input.base.startTime,
        duration_minutes: input.base.duration,
        max_players: input.base.maxPlayers,
        current_players: 0,
        status: input.base.status,
        is_private: input.base.isPrivate,
        tournament_id: input.base.tournamentId,
        is_league_challenge: Boolean(input.base.tournamentId),
        is_challenge: false,
        level: input.base.level,
        match_kind: input.base.matchKind,
        gender: input.base.gender,
        host_role: input.base.hostRole,
        match_finder: input.base.matchFinder,
        series_id: input.base.seriesId,
        metadata: { ...input.base.metadata, series_date: date },
      })
      .select("id")
      .single();

    if (error || !data) {
      logError("match.series.insert", error, { organizerId: input.organizerId, date });
      continue;
    }

    if (input.base.participants.length > 0) {
      const rows = input.base.participants.map((participant) => ({
        match_id: data.id,
        user_id: participant.userId,
        is_organizer: participant.isOrganizer,
        team: participant.team,
        metadata: { status: "confirmed", role: participant.role, added_by: input.organizerId },
        confirmed_at: new Date().toISOString(),
      }));
      const { error: participantError } = await input.supabase
        .from("match_participants")
        .insert(rows);
      if (participantError) {
        logError("match.series.participants", participantError, {
          matchId: data.id,
          organizerId: input.organizerId,
        });
      }
    }

    await resyncPlayerCount(input.supabase, data.id);
  }
}

/**
 * Mengirim WhatsApp "Anda diajak sparring" ke setiap sparring yang dipilih
 * host. Berjalan setelah match tersimpan; semua kegagalan ditelan dan dicatat.
 */
async function notifyChallengedOpponents(input: {
  supabase: ReturnType<typeof createClient>;
  organizerId: string;
  inviteeIds: string[];
  matchId: string;
  title: string;
  matchDate: string;
  startTime: string;
  courtName: string | null;
  category: string;
}): Promise<void> {
  if (input.inviteeIds.length === 0) return;
  try {
    const { data: host } = await input.supabase
      .from("public_players")
      .select("display_name, full_name")
      .eq("user_id", input.organizerId)
      .maybeSingle();
    const hostRow = host as { display_name?: string | null; full_name?: string | null } | null;
    const hostName = hostRow?.display_name || hostRow?.full_name || "Seorang pemain";

    const message = buildChallengeMessage({
      hostName,
      matchTitle: input.title,
      matchDate: input.matchDate,
      startTime: input.startTime,
      courtName: input.courtName,
      categoryLabel: MATCH_CATEGORY_LABELS[input.category as MatchCategory] ?? null,
      appUrl: SITE_URL,
      matchId: input.matchId,
      groupUrl: LEAGUE_WHATSAPP_GROUP_URL,
    });

    await Promise.all(
      input.inviteeIds.map((inviteeId) =>
        notifyChallengeViaWhatsapp({
          inviteeId,
          message,
          inviterId: input.organizerId,
          matchId: input.matchId,
        })
      )
    );
  } catch (error) {
    logError("match.create.whatsapp", error, { matchId: input.matchId });
  }
}

/**
 * Joins an Open Match.
 *
 * Capacity, duplicate and concurrency checks all live in the `join_match`
 * database function, which takes a row lock on the match before inserting.
 * The client-side code deliberately does not re-implement them: two players
 * tapping Join at the same instant must be serialised by the database, and a
 * fourth doubles player must never be able to squeeze in.
 */
export async function requestJoinOpenMatch(
  matchId: string,
  userId: string,
  preferredTeam: 1 | 2 | null = null
): Promise<void> {
  const supabase = createClient();

  const { data, error } = await supabase.rpc("join_match", {
    p_match_id: matchId,
    p_team: preferredTeam,
  });

  if (error) {
    logError("match.join", error, { matchId, userId });
    throw new Error(toUserMessage(error, "Gagal bergabung dengan pertandingan."));
  }

  const result = (data ?? {}) as { success?: boolean; message?: string };
  if (!result.success) {
    throw new Error(result.message || "Gagal bergabung dengan pertandingan.");
  }
}

/**
 * Withdraws from a match the caller did not organise.
 */
export async function leaveMatch(matchId: string, userId: string): Promise<void> {
  const supabase = createClient();

  const { data, error } = await supabase.rpc("leave_match", { p_match_id: matchId });

  if (error) {
    logError("match.leave", error, { matchId, userId });
    throw new Error(toUserMessage(error, "Gagal keluar dari pertandingan."));
  }

  const result = (data ?? {}) as { success?: boolean; message?: string };
  if (!result.success) {
    throw new Error(result.message || "Gagal keluar dari pertandingan.");
  }
}

async function assertOrganizer(matchId: string, userId: string) {
  const supabase = createClient();
  const { data: match } = await supabase
    .from("matches")
    .select("id, organizer_id")
    .eq("id", matchId)
    .maybeSingle();

  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.organizer_id !== userId) {
    throw new Error("Hanya penyelenggara pertandingan yang dapat melakukan tindakan ini.");
  }
  return supabase;
}

/**
 * Counts confirmed players (organizer included) for a match.
 */
async function countConfirmedPlayers(supabase: ReturnType<typeof createClient>, matchId: string): Promise<number> {
  const { data } = await supabase
    .from("match_participants")
    .select("is_organizer, metadata")
    .eq("match_id", matchId);

  return (data ?? []).filter(
    (row) => row.is_organizer || asParticipantMetadata(row.metadata).status === "confirmed"
  ).length;
}

/**
 * Resyncs the denormalised current_players column after a status change.
 * The database trigger only reacts to row inserts/deletes, so a pending row
 * that becomes confirmed would otherwise leave the counter stale.
 */
async function resyncPlayerCount(
  supabase: ReturnType<typeof createClient>,
  matchId: string
): Promise<void> {
  const confirmed = await countConfirmedPlayers(supabase, matchId);
  await supabase.from("matches").update({ current_players: confirmed }).eq("id", matchId);
}

/**
 * Accepts a participant request into an Open Match (organizer only).
 */
export async function acceptParticipantRequest(
  matchId: string,
  organizerUserId: string,
  participantUserId: string
): Promise<void> {
  const supabase = await assertOrganizer(matchId, organizerUserId);

  const { data: match } = await supabase
    .from("matches")
    .select("max_players, status, metadata, match_kind")
    .eq("id", matchId)
    .single();

  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.status !== "open") throw new Error("Pendaftaran pertandingan ini sudah ditutup.");

  const meta = asMetadata(match.metadata);
  const category = normalizeCategory(meta.category ?? "mens_singles");
  const logicalPlayers = logicalPlayerCap(meta, category, match.match_kind);
  // Kapasitas mengikuti `max_players` yang sudah memuat slot tambahan host.
  const capacity = capacityForMatch(match.max_players, logicalPlayers);
  const confirmed = await countConfirmedPlayers(supabase, matchId);
  if (confirmed >= capacity) {
    throw new Error("Slot pertandingan sudah penuh.");
  }

  const { data: participant } = await supabase
    .from("match_participants")
    .select("id, metadata, team")
    .eq("match_id", matchId)
    .eq("user_id", participantUserId)
    .maybeSingle();

  if (!participant) throw new Error("Permohonan peserta tidak ditemukan.");
  if (asParticipantMetadata(participant.metadata).status !== "pending") {
    throw new Error("Permohonan ini sudah diproses.");
  }

  const { data: roster } = await supabase
    .from("match_participants")
    .select("is_organizer, metadata, team")
    .eq("match_id", matchId);

  const teamOf = (value: unknown) => (value === 2 ? 2 : 1);
  const confirmedRoster = (roster ?? []).filter(
    (entry) => entry.is_organizer || asParticipantMetadata(entry.metadata).status === "confirmed"
  );
  const playersPerTeam = Math.max(1, Math.ceil(capacity / 2));
  const team1Count = confirmedRoster.filter((entry) => teamOf(entry.team) === 1).length;
  const team2Count = confirmedRoster.filter((entry) => teamOf(entry.team) === 2).length;
  const hasHostRow = confirmedRoster.some((entry) => Boolean(entry.is_organizer));
  const preferredTeam =
    participant.team === 1 ? 1 : participant.team === 2 ? 2 : null;
  let team: 1 | 2;
  if (capacity <= 1) {
    // Sesi coaching: satu pemain, tidak ada tim sparring.
    team = 1;
  } else if (capacity <= 2) {
    // Tanpa host bermain, pemain pertama boleh mengisi Tim 1.
    team = hasHostRow ? 2 : preferredTeam ?? (team1Count < 1 ? 1 : 2);
  } else if (preferredTeam) {
    const teamCount = preferredTeam === 1 ? team1Count : team2Count;
    if (teamCount >= playersPerTeam) {
      throw new Error(
        preferredTeam === 1 ? "Tim host sudah penuh." : "Tim sparring sudah penuh."
      );
    }
    team = preferredTeam;
  } else {
    team =
      team1Count < playersPerTeam && team1Count <= team2Count ? 1 : 2;
  }

  const { error: updateError } = await supabase
    .from("match_participants")
    .update({
      metadata: { status: "confirmed" },
      confirmed_at: new Date().toISOString(),
      team,
    })
    .eq("id", participant.id);

  if (updateError) throw updateError;

  const teamAfterAccept =
    confirmedRoster.filter((entry) => teamOf(entry.team) === team).length + 1;
  const matchBecomesFull = confirmed + 1 >= capacity;

  // Multiple players may wait for the same slot. Once the host picks one and
  // that slot (or the whole match) is full, close the remaining requests so
  // nobody is left waiting for a slot that can no longer be granted.
  if (matchBecomesFull || teamAfterAccept >= playersPerTeam) {
    const { data: remaining } = await supabase
      .from("match_participants")
      .select("id, user_id, team, metadata")
      .eq("match_id", matchId)
      .eq("is_organizer", false);

    const stale = (remaining ?? []).filter((row) => {
      if (row.user_id === participantUserId) return false;
      if (asParticipantMetadata(row.metadata).status !== "pending") return false;
      return matchBecomesFull || teamOf(row.team) === team;
    });

    for (const row of stale) {
      await supabase
        .from("match_participants")
        .update({ metadata: { ...asParticipantMetadata(row.metadata), status: "rejected" } })
        .eq("id", row.id);
    }
  }

  const newStatus: MatchStatus = confirmed + 1 >= capacity ? "full" : "open";

  const { error: matchUpdateError } = await supabase
    .from("matches")
    .update({
      current_players: confirmed + 1,
      status: newStatus,
    })
    .eq("id", matchId);

  if (matchUpdateError) throw matchUpdateError;

  // Peserta yang baru diterima ikut chat pertandingan. Best effort: kalau chat
  // belum pernah dibuka, RPC ini tidak membuat percakapan kosong.
  await syncMatchChatMembers(matchId);
}

/**
 * Konteks penambahan pemain komunitas ke Open Match.
 *
 * Dipakai bersama oleh daftar kandidat dan aksi tambah supaya aturan kapasitas,
 * duplikat, dan kelayakan selalu sama. Slot yang dihitung adalah slot yang
 * dibuka host (`metadata.open_slots`), dibatasi kapasitas logis pertandingan.
 */
interface CommunityAddContext {
  supabase: ReturnType<typeof createClient>;
  matchId: string;
  communityId: string;
  meta: MatchMetadata;
  capacity: number;
  confirmedCount: number;
  activeUserIds: Set<string>;
  team1Count: number;
  team2Count: number;
  hasHostRow: boolean;
  playersPerTeam: number;
  minRating: number;
  maxRating: number;
  gender: string;
}

async function loadCommunityAddContext(
  matchId: string,
  organizerUserId: string
): Promise<CommunityAddContext> {
  const supabase = await assertOrganizer(matchId, organizerUserId);

  const { data: match } = await supabase
    .from("matches")
    .select("id, organizer_id, community_id, status, max_players, metadata, match_kind, is_challenge")
    .eq("id", matchId)
    .maybeSingle();

  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.status !== "open") throw new Error("Pendaftaran pertandingan ini sudah ditutup.");
  if (match.is_challenge) {
    throw new Error("Pemain komunitas hanya dapat ditambahkan ke Open Match.");
  }
  if (!match.community_id) throw new Error("Pertandingan ini tidak terhubung ke komunitas.");

  const meta = asMetadata(match.metadata);
  if (meta.match_type === "private") {
    throw new Error("Pemain komunitas hanya dapat ditambahkan ke Open Match.");
  }

  const category = normalizeCategory(meta.category ?? "mens_singles");
  const logicalPlayers = logicalPlayerCap(meta, category, match.match_kind);

  const { data: roster } = await supabase
    .from("match_participants")
    .select("user_id, is_organizer, team, metadata, left_at")
    .eq("match_id", matchId);

  const rows = (roster ?? []) as Array<{
    user_id: string;
    is_organizer: boolean | null;
    team: number | null;
    metadata: unknown;
    left_at: string | null;
  }>;
  const activeRows = rows.filter((row) => row.left_at === null);
  const confirmedRows = activeRows.filter(
    (row) => row.is_organizer || asParticipantMetadata(row.metadata).status === "confirmed"
  );
  const hostRows = activeRows.filter((row) => row.is_organizer).length;

  // Host dapat membuka lebih sedikit slot daripada kapasitas logis; jangan
  // melewati jumlah slot yang dibuka. Slot tambahan (mexicano) tetap dihitung.
  const openSlotsRaw = Number(meta.open_slots);
  const capacity =
    Number.isFinite(openSlotsRaw) && openSlotsRaw >= 1
      ? Math.max(logicalPlayers, hostRows + openSlotsRaw)
      : capacityForMatch(match.max_players, logicalPlayers);
  const effectiveCapacity = Math.max(capacity, 1);

  const teamOf = (value: unknown) => (value === 2 ? 2 : 1);
  const team1Count = confirmedRows.filter((row) => teamOf(row.team) === 1).length;
  const team2Count = confirmedRows.filter((row) => teamOf(row.team) === 2).length;

  return {
    supabase,
    matchId,
    communityId: match.community_id,
    meta,
    capacity: effectiveCapacity,
    confirmedCount: confirmedRows.length,
    activeUserIds: new Set(activeRows.map((row) => row.user_id)),
    team1Count,
    team2Count,
    hasHostRow: hostRows > 0,
    playersPerTeam: Math.max(1, Math.ceil(effectiveCapacity / 2)),
    minRating: Number(meta.min_rating ?? 0),
    maxRating: Number(meta.max_rating ?? MPR_MAX_RATING),
    gender: typeof meta.gender === "string" ? meta.gender : "any",
  };
}

export interface CommunityPlayerOption {
  userId: string;
  fullName: string;
  rating: number;
  eligible: boolean;
  reason: string | null;
}

/**
 * Anggota komunitas pertandingan yang belum terdaftar dan dapat ditambahkan.
 * Hanya anggota berstatus `approved` pada komunitas pertandingan ini.
 */
export async function listCommunityPlayersForMatch(
  matchId: string,
  organizerUserId: string
): Promise<{ availableSlots: number; players: CommunityPlayerOption[] }> {
  const context = await loadCommunityAddContext(matchId, organizerUserId);

  const { data: members, error: memberError } = await context.supabase
    .from("community_members")
    .select("user_id")
    .eq("community_id", context.communityId)
    .eq("status", "approved");
  if (memberError) throw memberError;

  const memberIds = Array.from(
    new Set(
      ((members ?? []) as Array<{ user_id: string }>)
        .map((row) => row.user_id)
        .filter((id) => id && !context.activeUserIds.has(id))
    )
  );
  if (memberIds.length === 0) {
    return {
      availableSlots: Math.max(0, context.capacity - context.confirmedCount),
      players: [],
    };
  }

  const { data: profiles } = await context.supabase
    .from("public_players")
    .select("user_id, display_name, full_name, gender, current_rating")
    .in("user_id", memberIds);

  const players = ((profiles ?? []) as Array<{
    user_id: string;
    display_name: string | null;
    full_name: string | null;
    gender: string | null;
    current_rating: number | string | null;
  }>)
    .map((profile) => {
      const rating =
        profile.current_rating === null || profile.current_rating === undefined
          ? MPR_STARTING_RATING
          : Number(profile.current_rating);
      let reason: string | null = null;
      if (rating < context.minRating || rating > context.maxRating) {
        reason = `MPR di luar rentang ${formatRatingValue(context.minRating) ?? context.minRating}–${formatRatingValue(context.maxRating) ?? context.maxRating}`;
      } else if (!matchesGender(context.gender, profile.gender)) {
        reason = "Gender tidak sesuai dengan pertandingan";
      }
      return {
        userId: profile.user_id,
        fullName: profile.display_name || profile.full_name || "Pemain MATCHPOIN",
        rating,
        eligible: reason === null,
        reason,
      } satisfies CommunityPlayerOption;
    })
    .sort((a, b) => a.fullName.localeCompare(b.fullName));

  return {
    availableSlots: Math.max(0, context.capacity - context.confirmedCount),
    players,
  };
}

/**
 * Menambahkan anggota komunitas langsung sebagai pemain terkonfirmasi
 * (khusus penyelenggara Open Match).
 *
 * Aturan yang dijaga: hanya anggota komunitas pertandingan, tidak melebihi slot
 * yang dibuka host, tidak menduplikasi peserta aktif, dan tetap menghormati
 * rentang MPR serta batas gender pertandingan.
 */
export interface CommunityPlayerSelection {
  userId: string;
  team?: 1 | 2;
}

export async function addCommunityPlayersToMatch(
  matchId: string,
  organizerUserId: string,
  selections: Array<string | CommunityPlayerSelection>
): Promise<{ added: number }> {
  const requestedTeams = new Map<string, 1 | 2 | undefined>();
  for (const selection of selections) {
    if (typeof selection === "string") {
      const id = selection.trim();
      if (id && !requestedTeams.has(id)) requestedTeams.set(id, undefined);
      continue;
    }
    if (!selection || typeof selection.userId !== "string") continue;
    const id = selection.userId.trim();
    if (!id) continue;
    requestedTeams.set(id, selection.team === 2 ? 2 : selection.team === 1 ? 1 : undefined);
  }
  const requested = Array.from(requestedTeams.keys());
  if (requested.length === 0) throw new Error("Pilih minimal satu pemain komunitas.");

  const context = await loadCommunityAddContext(matchId, organizerUserId);
  const { supabase } = context;

  const { data: members, error: memberError } = await supabase
    .from("community_members")
    .select("user_id")
    .eq("community_id", context.communityId)
    .eq("status", "approved")
    .in("user_id", requested);
  if (memberError) throw memberError;

  const memberIds = new Set(
    ((members ?? []) as Array<{ user_id: string }>).map((row) => row.user_id)
  );
  const nonMembers = requested.filter((id) => !memberIds.has(id));
  if (nonMembers.length > 0) {
    throw new Error("Hanya anggota komunitas pertandingan ini yang dapat ditambahkan.");
  }

  const duplicate = requested.find((id) => context.activeUserIds.has(id));
  if (duplicate) {
    throw new Error("Sebagian pemain sudah terdaftar atau sedang menunggu di pertandingan ini.");
  }

  // Jumlah slot dikunci saat pertandingan dibuat. Menambah pemain komunitas
  // tidak boleh memperluas kapasitas; sisa slot yang tersedia menjadi batas.
  const availableSlots = Math.max(0, context.capacity - context.confirmedCount);
  if (requested.length > availableSlots) {
    throw new Error(
      availableSlots === 0
        ? "Slot pertandingan sudah penuh."
        : `Slot tersisa ${availableSlots}. Kurangi jumlah pemain yang dipilih.`
    );
  }
  const targetCapacity = context.capacity;

  const { data: profiles, error: profileError } = await supabase
    .from("public_players")
    .select("user_id, display_name, full_name, gender, current_rating")
    .in("user_id", requested);
  if (profileError) throw profileError;

  const profileById = new Map(
    ((profiles ?? []) as Array<{
      user_id: string;
      display_name: string | null;
      full_name: string | null;
      gender: string | null;
      current_rating: number | string | null;
    }>).map((row) => [row.user_id, row])
  );

  for (const userId of requested) {
    const profile = profileById.get(userId);
    if (!profile) throw new Error("Pemain komunitas tidak ditemukan.");
    const rating =
      profile.current_rating === null || profile.current_rating === undefined
        ? MPR_STARTING_RATING
        : Number(profile.current_rating);
    if (rating < context.minRating || rating > context.maxRating) {
      throw new Error(
        `${profile.display_name || profile.full_name || "Pemain"} berada di luar rentang MPR pertandingan.`
      );
    }
    if (!matchesGender(context.gender, profile.gender)) {
      throw new Error(
        `${profile.display_name || profile.full_name || "Pemain"} tidak sesuai batas gender pertandingan.`
      );
    }
  }

  // Baris lama (mis. pemain yang pernah keluar) dipakai ulang karena
  // (match_id, user_id) unik; baris baru dibuat bila belum ada.
  const { data: existingRows } = await supabase
    .from("match_participants")
    .select("id, user_id")
    .eq("match_id", matchId)
    .in("user_id", requested);
  const existingByUser = new Map(
    ((existingRows ?? []) as Array<{ id: string; user_id: string }>).map((row) => [
      row.user_id,
      row.id,
    ])
  );

  const teamCounts: Record<1 | 2, number> = {
    1: context.team1Count,
    2: context.team2Count,
  };
  const assignedTeam = new Map<string, 1 | 2>();
  const perTeam = Math.max(1, Math.ceil(targetCapacity / 2));

  for (const userId of requested) {
    const preference = requestedTeams.get(userId);
    let team: 1 | 2;
    if (targetCapacity <= 1) {
      team = 1;
    } else if (targetCapacity <= 2) {
      // Tunggal: host selalu Tim A, sparring Tim B.
      team = context.hasHostRow ? 2 : teamCounts[1] < 1 ? 1 : 2;
    } else if (preference) {
      if (teamCounts[preference] >= perTeam) {
        throw new Error(`Tim ${preference === 1 ? "A" : "B"} sudah penuh.`);
      }
      team = preference;
    } else {
      // Tanpa pilihan host, isi tim yang masih punya slot dan lebih sedikit
      // pemain agar ganda tetap seimbang (2 vs 2).
      const team1Available = teamCounts[1] < perTeam;
      const team2Available = teamCounts[2] < perTeam;
      if (team1Available && (!team2Available || teamCounts[1] <= teamCounts[2])) {
        team = 1;
      } else if (team2Available) {
        team = 2;
      } else {
        throw new Error("Slot pertandingan sudah penuh.");
      }
    }
    teamCounts[team] += 1;
    assignedTeam.set(userId, team);
  }

  for (const userId of requested) {
    const team = assignedTeam.get(userId) ?? 1;
    const metadata = {
      status: "confirmed",
      role: "community_member",
      added_by: organizerUserId,
    };
    const confirmedAt = new Date().toISOString();
    const existingId = existingByUser.get(userId);

    if (existingId) {
      const { error } = await supabase
        .from("match_participants")
        .update({ metadata, team, confirmed_at: confirmedAt, left_at: null })
        .eq("id", existingId);
      if (error) throw error;
    } else {
      const { error } = await supabase.from("match_participants").insert({
        match_id: matchId,
        user_id: userId,
        is_organizer: false,
        team,
        metadata,
        confirmed_at: confirmedAt,
      });
      if (error) throw error;
    }
  }

  await resyncPlayerCount(supabase, matchId);
  const finalCount = context.confirmedCount + requested.length;
  await supabase
    .from("matches")
    .update({ status: finalCount >= targetCapacity ? "full" : "open" })
    .eq("id", matchId);

  // Pemain baru langsung ikut chat pertandingan. Best effort.
  await syncMatchChatMembers(matchId);

  return { added: requested.length };
}

/**
 * Menyusun ulang tim peserta terkonfirmasi (khusus penyelenggara).
 *
 * Dipakai setelah pertandingan dibuat, termasuk setelah komunitas dan anggota
 * komunitas ditambahkan: host tetap dapat memindahkan pemain antara Tim A dan
 * Tim B selama pertandingan belum selesai. Host/organizer selalu di Tim A dan
 * kapasitas tiap tim tidak boleh terlampaui.
 */
export async function updateMatchLineup(
  matchId: string,
  organizerUserId: string,
  assignments: Array<{ userId: string; team: 1 | 2 }>
): Promise<{ updated: number }> {
  if (assignments.length === 0) throw new Error("Pilih pemain yang akan dipindahkan.");
  const supabase = await assertOrganizer(matchId, organizerUserId);

  const { data: match } = await supabase
    .from("matches")
    .select("id, organizer_id, status, max_players, metadata, match_kind, is_challenge, is_private")
    .eq("id", matchId)
    .maybeSingle();
  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.status !== "open" && match.status !== "full") {
    throw new Error("Susunan pemain tidak dapat diubah pada status pertandingan ini.");
  }
  if (match.is_challenge || match.is_private) {
    throw new Error("Susunan tim hanya dapat diubah pada Open Match.");
  }

  const meta = asMetadata(match.metadata);
  if (meta.format === "mexicano") {
    throw new Error("Susunan tim Mexicano diatur lewat jadwal rotasi.");
  }
  if (meta.match_type === "private") {
    throw new Error("Susunan tim hanya dapat diubah pada Open Match.");
  }

  const { data: roster, error } = await supabase
    .from("match_participants")
    .select("id, user_id, is_organizer, team, metadata, left_at")
    .eq("match_id", matchId);
  if (error) throw error;

  const rows = (roster ?? []) as Array<{
    id: string;
    user_id: string;
    is_organizer: boolean | null;
    team: number | null;
    metadata: unknown;
    left_at: string | null;
  }>;
  const confirmedRows = rows.filter(
    (row) =>
      row.left_at === null &&
      (row.is_organizer ||
        row.user_id === match.organizer_id ||
        asParticipantMetadata(row.metadata).status === "confirmed")
  );
  const rowByUser = new Map(confirmedRows.map((row) => [row.user_id, row]));

  const category = normalizeCategory(meta.category ?? "mens_singles");
  const logicalPlayers = logicalPlayerCap(meta, category, match.match_kind);
  const capacity = capacityForMatch(match.max_players, logicalPlayers);
  const playersPerTeam = Math.max(1, Math.ceil(capacity / 2));

  // Terapkan perubahan pada salinan susunan saat ini agar pengecekan kapasitas
  // memperhitungkan seluruh peserta, bukan hanya pemain yang dikirim.
  const finalTeam = new Map<string, 1 | 2>();
  for (const row of confirmedRows) {
    const isHost = row.is_organizer || row.user_id === match.organizer_id;
    finalTeam.set(row.user_id, isHost ? 1 : row.team === 2 ? 2 : 1);
  }

  const seen = new Set<string>();
  for (const assignment of assignments) {
    if (seen.has(assignment.userId)) {
      throw new Error(DUPLICATE_PLAYER_MESSAGE);
    }
    seen.add(assignment.userId);
    const row = rowByUser.get(assignment.userId);
    if (!row) throw new Error("Hanya pemain terkonfirmasi yang dapat disusun.");
    const isHost = row.is_organizer || assignment.userId === match.organizer_id;
    if (isHost && assignment.team === 2) {
      throw new Error("Host selalu berada di Tim A.");
    }
    finalTeam.set(assignment.userId, isHost ? 1 : assignment.team === 2 ? 2 : 1);
  }

  let team1Count = 0;
  let team2Count = 0;
  for (const team of Array.from(finalTeam.values())) {
    if (team === 1) team1Count += 1;
    else team2Count += 1;
  }
  if (team1Count > playersPerTeam || team2Count > playersPerTeam) {
    throw new Error(
      `Maksimal ${playersPerTeam} pemain per tim (Tim A: ${team1Count}, Tim B: ${team2Count}).`
    );
  }

  for (const assignment of assignments) {
    const row = rowByUser.get(assignment.userId);
    if (!row) continue;
    const { error: updateError } = await supabase
      .from("match_participants")
      .update({ team: finalTeam.get(assignment.userId) ?? 1 })
      .eq("id", row.id);
    if (updateError) throw updateError;
  }

  return { updated: assignments.length };
}

/**
 * Mengubah jumlah pemain (kapasitas) Open Match setelah pertandingan dibuat.
 *
 * Hanya penyelenggara, hanya selama pendaftaran masih dibuka, dan tidak boleh
 * lebih kecil dari jumlah pemain yang sudah menempati slot (host,
 * terkonfirmasi, dan undangan) agar tidak ada pemain yang tiba-tiba kehilangan
 * slot. Permohonan yang masih menunggu persetujuan tidak dihitung: jumlah
 * pemain sepenuhnya ditentukan host. Kapasitas baru langsung dipakai RPC join
 * dan panel pemain komunitas.
 */
export async function updateMatchCapacity(
  matchId: string,
  organizerUserId: string,
  requestedCapacity: number
): Promise<{ maxPlayers: number; openSlots: number }> {
  const capacity = Math.trunc(Number(requestedCapacity));
  if (!Number.isFinite(capacity) || capacity < 1) {
    throw new Error("Jumlah pemain tidak valid.");
  }
  if (capacity > MAX_OPEN_MATCH_CAPACITY) {
    throw new Error(`Jumlah pemain maksimal ${MAX_OPEN_MATCH_CAPACITY}.`);
  }

  const supabase = await assertOrganizer(matchId, organizerUserId);

  const { data: match } = await supabase
    .from("matches")
    .select("id, organizer_id, status, max_players, metadata, match_kind, is_challenge, is_private")
    .eq("id", matchId)
    .maybeSingle();
  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.status !== "open" && match.status !== "full") {
    throw new Error("Jumlah pemain hanya dapat diubah selama pendaftaran masih dibuka.");
  }
  const meta = asMetadata(match.metadata);
  if (match.is_challenge || match.is_private || meta.match_type === "private") {
    throw new Error("Jumlah pemain hanya dapat diubah pada Open Match.");
  }

  const category = normalizeCategory(meta.category ?? "mens_singles");
  const minimum = Math.max(
    logicalPlayerCap(meta, category, match.match_kind),
    1
  );

  const { data: roster, error } = await supabase
    .from("match_participants")
    .select("user_id, is_organizer, metadata, left_at")
    .eq("match_id", matchId);
  if (error) throw error;

  const activeRows = ((roster ?? []) as Array<{
    user_id: string;
    is_organizer: boolean | null;
    metadata: unknown;
    left_at: string | null;
  }>).filter((row) => row.left_at === null);

  // Jumlah pemain ditentukan host. Permohonan slot yang masih "pending" belum
  // menempati slot, jadi tidak boleh menahan host menurunkan kapasitas. Yang
  // menjadi lantai hanya peserta yang sudah pasti mengisi slot: host, pemain
  // terkonfirmasi, dan undangan yang masih berlaku.
  const reservedRows = activeRows.filter((row) => {
    if (row.is_organizer) return true;
    const status = asParticipantMetadata(row.metadata).status;
    return status === "confirmed" || status === "invited";
  });

  const floor = Math.max(minimum, reservedRows.length);
  if (capacity < floor) {
    throw new Error(`Jumlah pemain minimal ${floor} untuk pertandingan ini.`);
  }

  const hostRows = activeRows.filter((row) => row.is_organizer).length;
  const confirmed = activeRows.filter(
    (row) => row.is_organizer || asParticipantMetadata(row.metadata).status === "confirmed"
  ).length;

  const { error: updateError } = await supabase
    .from("matches")
    .update({
      max_players: capacity,
      metadata: { ...meta, open_slots: Math.max(1, capacity - hostRows) },
      status: confirmed >= capacity ? "full" : "open",
    })
    .eq("id", matchId);
  if (updateError) throw updateError;

  return { maxPlayers: capacity, openSlots: Math.max(1, capacity - hostRows) };
}

/**
 * Mengubah pasangan tetap (Fix Partner) Open Match ganda setelah pertandingan
 * dibuat.
 *
 * Hanya penyelenggara, hanya selama pendaftaran masih dibuka, dan hanya untuk
 * ganda di luar turnamen/ajakan sparring — aturan yang sama dengan saat
 * pembuatan. Fitur ini berguna ketika pemain baru dari luar komunitas mendaftar:
 * host menerima permohonannya dulu, lalu menguncinya berpasangan. Kedua pemain
 * harus peserta terkonfirmasi di pertandingan ini dan satu pemain hanya boleh
 * berada dalam satu pasangan. Daftar yang tersimpan dipakai generator rotasi
 * Mexicano lewat `fixedPartnerLocks` di halaman pertandingan.
 */
export async function updateFixedPartnerPairs(
  matchId: string,
  organizerUserId: string,
  requestedPairs: unknown
): Promise<{ pairs: string[][] }> {
  const supabase = await assertOrganizer(matchId, organizerUserId);

  const { data: match } = await supabase
    .from("matches")
    .select("id, organizer_id, status, metadata, match_kind, is_challenge, tournament_id")
    .eq("id", matchId)
    .maybeSingle();
  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.status !== "open" && match.status !== "full") {
    throw new Error("Pasangan tetap hanya dapat diubah selama pendaftaran masih dibuka.");
  }
  if (match.is_challenge || match.tournament_id) {
    throw new Error("Pasangan tetap hanya dapat diatur pada Open Match di luar turnamen.");
  }

  const meta = asMetadata(match.metadata);
  const category = normalizeCategory(meta.category ?? "mens_singles");
  if (!category.includes("doubles") && match.match_kind !== "double") {
    throw new Error("Pasangan tetap hanya dapat diatur pada pertandingan ganda.");
  }

  const pairs = normalizeFixedPartnerPairs(requestedPairs);
  if (pairs.length > MAX_FIXED_PAIRS) {
    throw new Error(`Pasangan tetap maksimal ${MAX_FIXED_PAIRS} pasangan.`);
  }

  const { data: roster, error } = await supabase
    .from("match_participants")
    .select("user_id, is_organizer, metadata, left_at")
    .eq("match_id", matchId);
  if (error) throw error;

  const confirmed = new Set(
    ((roster ?? []) as Array<{
      user_id: string;
      is_organizer: boolean | null;
      metadata: unknown;
      left_at: string | null;
    }>)
      .filter((row) => row.left_at === null)
      .filter(
        (row) => row.is_organizer || asParticipantMetadata(row.metadata).status === "confirmed"
      )
      .map((row) => row.user_id)
  );

  const seen = new Set<string>();
  for (const [a, b] of pairs) {
    if (!confirmed.has(a) || !confirmed.has(b)) {
      throw new Error("Pasangan tetap harus berisi dua pemain terkonfirmasi yang berbeda.");
    }
    if (seen.has(a) || seen.has(b)) {
      throw new Error("Satu pemain hanya boleh berada dalam satu pasangan tetap.");
    }
    seen.add(a);
    seen.add(b);
  }

  const organizerPair = pairs.find((pair) => pair.includes(organizerUserId));
  const fixedPartnerUserId = organizerPair
    ? organizerPair.find((id) => id !== organizerUserId) ?? null
    : null;

  const { error: updateError } = await supabase
    .from("matches")
    .update({
      metadata: {
        ...meta,
        fixed_partner_pairs: pairs.length > 0 ? pairs : null,
        // Kolom partner tunggal lama hanya ikut ketika organizer memang masuk
        // salah satu pasangan; mengosongkan daftar tidak menghapus data lama.
        ...(pairs.length > 0 ? { fixed_partner_user_id: fixedPartnerUserId } : {}),
      },
    })
    .eq("id", matchId);
  if (updateError) throw updateError;

  return { pairs };
}

/** Pengaturan pertandingan yang boleh diubah host setelah pertandingan dibuat. */
export interface UpdateMatchSettingsInput {
  title?: string;
  description?: string | null;
  matchDate?: string;
  startTime?: string;
  endTime?: string;
  courtName?: string;
  province?: string;
  cityName?: string;
  minRating?: number | string | null;
  maxRating?: number | string | null;
  gender?: string;
  /** Jenis pertandingan baru: "single" atau "double". Kosong = tidak diubah. */
  matchKind?: string;
  isPrivate?: boolean;
  openSlots?: number | string | null;
  /** Komunitas yang dipasang pada pertandingan; null melepas komunitas. */
  communityId?: string | null;
}

/**
 * Mengubah pengaturan pertandingan setelah pertandingan dibuat.
 *
 * Ini "membuat pertandingan lagi" tanpa membuat baris baru: host boleh
 * memperbaiki judul, deskripsi, jadwal, lokasi, rentang MPR rekomendasi, batas
 * gender, dan slot yang dibuka. Aturan yang dijaga sama dengan alur pembuatan:
 *
 *  - hanya penyelenggara pertandingan (`assertOrganizer`);
 *  - hanya selama pendaftaran masih dibuka (`open`/`full`) — sama seperti
 *    `updateMatchCapacity`, `updateFixedPartnerPairs`, dan `updateMatchLineup`;
 *  - ajakan sparring (`is_challenge`) tidak boleh diubah karena lawannya sudah
 *    diundang dan menunggu jawaban;
 *  - jenis pertandingan (tunggal/ganda) boleh diubah selama format rotasi
 *    (Mexicano) atau jumlah peserta yang sudah menempati slot masih sesuai
 *    format baru.
 *
 * Kapasitas (`max_players`) tidak pernah turun di bawah jumlah pemain yang
 * sudah menempati slot (host, terkonfirmasi, undangan) — permohonan yang masih
 * menunggu tidak dihitung karena jumlah pemain ditentukan host — dan
 * `metadata.open_slots` dihitung ulang dari kapasitas tersebut.
 */
export async function updateMatchSettings(
  matchId: string,
  organizerUserId: string,
  input: UpdateMatchSettingsInput
): Promise<{ matchId: string; maxPlayers: number; openSlots: number }> {
  const supabase = await assertOrganizer(matchId, organizerUserId);

  const { data: match, error: matchError } = await supabase
    .from("matches")
    .select(
      "id, organizer_id, status, max_players, metadata, match_kind, is_challenge, is_private, match_date, start_time, duration_minutes"
    )
    .eq("id", matchId)
    .maybeSingle();
  if (matchError) throw new Error(toUserMessage(matchError, "Pertandingan tidak dapat dibaca."));
  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (!isEditableMatchStatus(match.status)) {
    throw new Error("Pengaturan hanya dapat diubah selama pendaftaran masih dibuka.");
  }
  if (match.is_challenge) {
    throw new Error("Pengaturan pertandingan tidak dapat diubah pada ajakan sparring.");
  }

  const meta = asMetadata(match.metadata);
  const currentMatchKind =
    match.match_kind === "double" || match.match_kind === "single"
      ? match.match_kind
      : normalizeCategory(meta.category ?? "mens_singles").includes("doubles")
      ? "double"
      : "single";

  // ---- Jadwal & lokasi -------------------------------------------------
  const title = (input.title ?? "").trim();
  if (title.length < MATCH_TITLE_MIN) {
    throw new Error(`Judul pertandingan minimal ${MATCH_TITLE_MIN} karakter.`);
  }
  if (title.length > MATCH_TITLE_MAX) {
    throw new Error(`Judul pertandingan maksimal ${MATCH_TITLE_MAX} karakter.`);
  }

  const schedule = normalizeSettingsSchedule({
    matchDate: input.matchDate,
    startTime: input.startTime,
    endTime: input.endTime,
  });

  const courtName = (input.courtName ?? "").trim();
  if (courtName.length < 2) {
    throw new Error("Nama lapangan minimal 2 karakter.");
  }
  const province = (input.province ?? "").trim();
  const cityName = (input.cityName ?? "").trim();

  // ---- Rentang MPR rekomendasi & batas gender --------------------------
  const ratingRange = normalizeSettingsRatingRange(input.minRating, input.maxRating);
  const gender =
    typeof input.gender === "string" && ["male", "female", "mixed", "any"].includes(input.gender)
      ? input.gender
      : typeof meta.gender === "string"
      ? meta.gender
      : "any";

  // ---- Jenis pertandingan (tunggal/ganda) ------------------------------
  const nextMatchKind: "single" | "double" =
    input.matchKind === "double" || input.matchKind === "single"
      ? input.matchKind
      : currentMatchKind;
  const category: MatchCategory =
    nextMatchKind === "double"
      ? gender === "female"
        ? "womens_doubles"
        : gender === "mixed"
        ? "mixed_doubles"
        : "mens_doubles"
      : gender === "female"
      ? "womens_singles"
      : "mens_singles";
  const logicalPlayers = logicalPlayerCap(meta, category, nextMatchKind);

  // ---- Slot terbuka & kapasitas ---------------------------------------
  const { data: roster, error: rosterError } = await supabase
    .from("match_participants")
    .select("user_id, is_organizer, metadata, left_at")
    .eq("match_id", matchId);
  if (rosterError) throw new Error(toUserMessage(rosterError, "Data peserta tidak dapat dibaca."));

  const activeRows = ((roster ?? []) as Array<{
    user_id: string;
    is_organizer: boolean | null;
    metadata: unknown;
    left_at: string | null;
  }>).filter((row) => row.left_at === null);
  const hostRows = activeRows.filter((row) => row.is_organizer).length;
  // Baris yang benar-benar menempati slot. Permohonan "pending" belum tentu
  // diterima, jadi tidak ikut menentukan jumlah pemain minimum — host yang
  // memutuskan kapasitas lewat slot yang dibuka.
  const reservedRows = activeRows.filter((row) => {
    if (row.is_organizer) return true;
    const status = asParticipantMetadata(row.metadata).status;
    return status === "confirmed" || status === "invited";
  });
  // Status harus mengikuti kapasitas baru: pertandingan `full` yang slotnya
  // ditambah kembali `open` agar pemain baru bisa diterima. Status hanya
  // dihitung dari pemain terkonfirmasi (undangan belum tentu diterima),
  // sedangkan lantai kapasitas memakai `reservedRows`.
  const confirmedRows = activeRows.filter(
    (row) => row.is_organizer || asParticipantMetadata(row.metadata).status === "confirmed"
  ).length;

  // Format standar (bukan rotasi) tidak bisa menampung lebih dari 2 pemain
  // yang sudah menempati slot saat diubah ke tunggal; minta host mengurangi
  // peserta dahulu.
  if (nextMatchKind === "single" && meta.format !== "mexicano" && reservedRows.length > 2) {
    throw new Error("Ubah ke tunggal hanya bisa bila peserta terkonfirmasi maksimal 2 orang.");
  }

  const capacity = resolveSettingsCapacity({
    requestedOpenSlots: input.openSlots,
    reservedRowCount: reservedRows.length,
    hostRowCount: hostRows,
    minimumPlayers: logicalPlayers,
    logicalPlayers,
  });

  const isPrivate =
    input.isPrivate === undefined || input.isPrivate === null
      ? Boolean(match.is_private) || meta.match_type === "private"
      : input.isPrivate === true;

  // Komunitas hanya boleh dipasang/dilepas host yang benar-benar mengelolanya;
  // memakai validator yang sama dengan alur pembuatan pertandingan.
  let communityId: string | null | undefined;
  if (input.communityId !== undefined) {
    const requested = (input.communityId ?? "").trim();
    if (!requested) {
      communityId = null;
    } else {
      communityId = await resolveMatchCommunityId(supabase, organizerUserId, requested);
    }
  }

  const nextMetadata: MatchMetadata = {
    ...meta,
    min_rating: ratingRange.min,
    max_rating: ratingRange.max,
    end_time: schedule.endTime,
    open_slots: capacity.openSlots,
    // Jaga metadata sejalan dengan kolom `is_private` agar pemeriksaan
    // "Open Match" (mis. tambah pemain komunitas, susunan tim, kapasitas)
    // tidak bertentangan setelah host mengubah privasi.
    match_type: isPrivate ? "private" : "open",
    gender,
    category,
    match_kind: nextMatchKind,
    court_name: courtName,
    court_province: province || null,
    court_city: cityName || null,
    court_address: [courtName, cityName, province].filter(Boolean).join(", ") || null,
  };

  const { error: updateError } = await supabase
    .from("matches")
    .update({
      title,
      // Deskripsi hanya ditulis bila dikirim, sehingga pemanggil yang tidak
      // menyertakannya tidak menghapus deskripsi yang sudah ada.
      ...(input.description !== undefined
        ? { description: (input.description ?? "").trim() || null }
        : {}),
      match_date: schedule.matchDate,
      start_time: schedule.startTime,
      duration_minutes: schedule.durationMinutes,
      max_players: capacity.capacity,
      status: confirmedRows >= capacity.capacity ? "full" : "open",
      is_private: isPrivate,
      gender,
      match_kind: nextMatchKind,
      ...(communityId !== undefined ? { community_id: communityId } : {}),
      metadata: nextMetadata,
    })
    .eq("id", matchId);
  if (updateError) throw new Error(toUserMessage(updateError, "Pengaturan pertandingan gagal disimpan."));

  return { matchId, maxPlayers: capacity.capacity, openSlots: capacity.openSlots };
}

/**
 * Memeriksa hak akses foto bersama: penyelenggara atau peserta aktif.
 *
 * Dipakai bersama oleh unggah dan hapus foto bersama. Mengembalikan baris
 * pertandingan (metadata ikut dibaca) dan writer yang tepat: peserta tidak
 * boleh mengubah `matches` di bawah RLS, jadi mereka memakai admin client —
 * pola yang sama dengan `cancelOpenMatch`.
 */
async function assertMatchPhotoAccess(matchId: string, userId: string) {
  const supabase = createClient();
  const { data: match } = await supabase
    .from("matches")
    .select("id, organizer_id, metadata")
    .eq("id", matchId)
    .maybeSingle();

  if (!match) throw new Error("Pertandingan tidak ditemukan.");

  const isOrganizer = match.organizer_id === userId;
  if (!isOrganizer) {
    const { data: participant } = await supabase
      .from("match_participants")
      .select("id, is_organizer, metadata")
      .eq("match_id", matchId)
      .eq("user_id", userId)
      .maybeSingle();
    const status = asParticipantMetadata(participant?.metadata).status;
    if (!participant || !(participant.is_organizer || status === "confirmed")) {
      throw new Error("Hanya penyelenggara atau peserta pertandingan yang dapat mengubah foto bersama.");
    }
  }

  return {
    match,
    writer: isOrganizer ? supabase : (createAdminClient() ?? supabase),
  };
}

/**
 * Menyimpan foto bersama pertandingan (OPSIONAL, satu foto).
 *
 * Foto lama dihapus dari Storage setelah metadata tersimpan, sehingga bila
 * penghapusan gagal pertandingan tetap punya foto yang sah. Berkas sudah
 * divalidasi pemanggil (`validateGroupPhoto`): format dari isi berkas,
 * ukuran dibatasi, metadata EXIF/GPS dibuang.
 */
export async function setMatchGroupPhoto(
  matchId: string,
  userId: string,
  input: { bytes: Uint8Array; contentType: string; extension: string }
): Promise<{ path: string; url: string }> {
  const { match, writer } = await assertMatchPhotoAccess(matchId, userId);
  const meta = asMetadata(match.metadata);
  const previous = readGroupPhoto(meta);

  const path = await uploadMatchGroupPhoto({
    matchId,
    userId,
    bytes: input.bytes,
    contentType: input.contentType,
    extension: input.extension,
  });

  const nextMetadata = withGroupPhoto(meta, {
    path,
    uploadedBy: userId,
    uploadedAt: new Date().toISOString(),
  });

  const { error } = await writer
    .from("matches")
    .update({ metadata: nextMetadata })
    .eq("id", matchId);

  if (error) {
    // Jangan tinggalkan berkas yatim bila metadata gagal disimpan.
    await removeMatchGroupPhotoObject(path);
    logError("match.group_photo.save", error, { matchId, userId });
    throw new Error(toUserMessage(error, "Foto bersama gagal disimpan."));
  }

  if (previous?.path && previous.path !== path) {
    await removeMatchGroupPhotoObject(previous.path);
  }

  return { path, url: publicMatchGroupPhotoUrl(path) };
}

/** Menghapus foto bersama pertandingan (penyelenggara atau peserta). */
export async function clearMatchGroupPhoto(matchId: string, userId: string): Promise<void> {
  const { match, writer } = await assertMatchPhotoAccess(matchId, userId);
  const meta = asMetadata(match.metadata);
  const current = readGroupPhoto(meta);
  if (!current) return;

  const { error } = await writer
    .from("matches")
    .update({ metadata: withoutGroupPhoto(meta) })
    .eq("id", matchId);

  if (error) {
    logError("match.group_photo.clear", error, { matchId, userId });
    throw new Error(toUserMessage(error, "Foto bersama gagal dihapus."));
  }

  await removeMatchGroupPhotoObject(current.path);
}

/**
 * Memasang komunitas ke pertandingan yang sudah dibuat (khusus penyelenggara).
 * Hanya Open Match yang masih membuka pendaftaran; setelah komunitas terpasang,
 * penyelenggara dapat menambahkan anggota komunitas lewat panel pemain komunitas.
 */
export async function attachCommunityToMatch(
  matchId: string,
  organizerUserId: string,
  communityId: string
): Promise<{ communityId: string }> {
  const supabase = await assertOrganizer(matchId, organizerUserId);

  const { data: match } = await supabase
    .from("matches")
    .select("id, status, community_id, is_challenge, is_private")
    .eq("id", matchId)
    .maybeSingle();

  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.is_challenge) {
    throw new Error("Komunitas hanya dapat dipasang pada Open Match.");
  }
  if (match.is_private) {
    throw new Error("Komunitas hanya dapat dipasang pada pertandingan publik.");
  }
  if (match.status !== "open") {
    throw new Error("Komunitas hanya dapat dipasang selama pendaftaran masih dibuka.");
  }
  if (match.community_id) {
    throw new Error("Pertandingan ini sudah terhubung ke komunitas.");
  }

  const resolvedId = await resolveMatchCommunityId(supabase, organizerUserId, communityId);
  if (!resolvedId) throw new Error("Pilih komunitas terlebih dahulu.");

  const { error } = await supabase
    .from("matches")
    .update({ community_id: resolvedId })
    .eq("id", matchId);
  if (error) throw error;

  return { communityId: resolvedId };
}

/**
 * Rejects a participant request (organizer only).
 */
export async function rejectParticipantRequest(
  matchId: string,
  organizerUserId: string,
  participantUserId: string
): Promise<void> {
  const supabase = await assertOrganizer(matchId, organizerUserId);

  // Locate the participant row first: RLS has no DELETE policy for
  // match_participants, so a rejection is recorded as a status change instead.
  const { data: row } = await supabase
    .from("match_participants")
    .select("id, metadata")
    .eq("match_id", matchId)
    .eq("user_id", participantUserId)
    .eq("is_organizer", false)
    .maybeSingle();

  if (!row) throw new Error("Peserta tidak ditemukan.");

  const { error } = await supabase
    .from("match_participants")
    .update({ metadata: { ...asParticipantMetadata(row.metadata), status: "rejected" } })
    .eq("id", row.id);

  if (error) {
    logError("match.reject", error, { matchId, participantUserId });
    throw new Error(toUserMessage(error, "Gagal menolak peserta."));
  }

  await resyncPlayerCount(supabase, matchId);
}

/**
 * Mengeluarkan pemain yang sudah terdaftar dari sebuah pertandingan
 * (khusus penyelenggara).
 *
 * Berbeda dari `rejectParticipantRequest` yang hanya menolak permohonan
 * `pending`, fungsi ini juga melepas pemain yang sudah `confirmed` sehingga
 * slotnya terbuka kembali. Baris peserta tidak dihapus (riwayat tetap utuh):
 * statusnya diubah menjadi `cancelled` (atau `rejected` untuk permohonan yang
 * belum disetujui) dan `removed_by` dicatat agar pengeluaran oleh host dapat
 * dibedakan dari pemain yang keluar sendiri.
 *
 * `left_at` sengaja tidak diisi: kolom itu dipakai `join_match` sebagai penanda
 * baris yang masih aktif, sedangkan baris berstatus `cancelled` sudah dibaca
 * ulang dan dipakai kembali saat pemain yang sama mendaftar lagi (tabel punya
 * indeks unik `match_id, user_id`).
 */
export async function removeMatchParticipant(
  matchId: string,
  organizerUserId: string,
  participantUserId: string
): Promise<void> {
  const supabase = await assertOrganizer(matchId, organizerUserId);

  if (participantUserId === organizerUserId) {
    throw new Error("Penyelenggara tidak dapat dikeluarkan dari pertandingannya sendiri.");
  }

  const { data: match } = await supabase
    .from("matches")
    .select("id, status")
    .eq("id", matchId)
    .maybeSingle();

  if (!match) throw new Error("Pertandingan tidak ditemukan.");
  if (match.status !== "open" && match.status !== "full") {
    throw new Error("Pemain hanya dapat dihapus sebelum pertandingan selesai.");
  }

  const { data: row, error: readError } = await supabase
    .from("match_participants")
    .select("id, metadata")
    .eq("match_id", matchId)
    .eq("user_id", participantUserId)
    .eq("is_organizer", false)
    .maybeSingle();

  if (readError) {
    logError("match.remove_participant.read", readError, { matchId, participantUserId });
    throw new Error(toUserMessage(readError, "Peserta tidak dapat dibaca."));
  }
  if (!row) throw new Error("Peserta tidak ditemukan.");

  const metadata = asParticipantMetadata(row.metadata);
  if (!isActiveParticipantStatus(metadata.status)) {
    throw new Error("Pemain ini sudah tidak terdaftar di pertandingan.");
  }

  // Permohonan yang belum disetujui tetap dicatat sebagai penolakan supaya
  // alur approve/reject konsisten; pemain terkonfirmasi dicatat sebagai
  // pembatalan oleh host.
  const nextStatus = metadata.status === "confirmed" ? "cancelled" : "rejected";
  const { error } = await supabase
    .from("match_participants")
    .update({
      metadata: {
        ...metadata,
        status: nextStatus,
        removed_by: organizerUserId,
        removed_at: new Date().toISOString(),
      },
    })
    .eq("id", row.id);

  if (error) {
    logError("match.remove_participant", error, { matchId, participantUserId });
    throw new Error(toUserMessage(error, "Gagal menghapus pemain dari pertandingan."));
  }

  await resyncPlayerCount(supabase, matchId);

  // Slot yang baru kosong membuka kembali pendaftaran.
  if (match.status === "full") {
    await supabase.from("matches").update({ status: "open" }).eq("id", matchId);
  }

  // Pemain yang keluar tidak lagi ikut chat pertandingan. Best effort.
  await syncMatchChatMembers(matchId);
}

/**
 * Membatalkan permohonan slot milik sendiri (hanya pemohon).
 *
 * Permohonan yang masih "pending" diubah menjadi "cancelled" sehingga hilang
 * dari daftar permohonan host tanpa menghapus riwayatnya. Alur approve/reject
 * milik host tidak berubah: keduanya tetap membaca status "pending" saja.
 */
export async function cancelJoinRequest(matchId: string, userId: string): Promise<void> {
  const supabase = createClient();

  const { data: row, error: readError } = await supabase
    .from("match_participants")
    .select("id, user_id, is_organizer, metadata")
    .eq("match_id", matchId)
    .eq("user_id", userId)
    .eq("is_organizer", false)
    .maybeSingle();

  if (readError) {
    logError("match.cancel_request.read", readError, { matchId, userId });
    throw new Error(toUserMessage(readError, "Permohonan tidak dapat dibaca."));
  }
  if (!row) throw new Error("Permohonan tidak ditemukan.");

  const metadata = asParticipantMetadata(row.metadata);
  if (metadata.status !== "pending") {
    throw new Error("Hanya permohonan yang masih menunggu persetujuan yang dapat dibatalkan.");
  }

  const { error } = await supabase
    .from("match_participants")
    .update({ metadata: { ...metadata, status: "cancelled" } })
    .eq("id", row.id)
    .eq("user_id", userId);

  if (error) {
    logError("match.cancel_request", error, { matchId, userId });
    throw new Error(toUserMessage(error, "Permohonan gagal dibatalkan."));
  }

  await resyncPlayerCount(supabase, matchId);
}

/**
 * Membatalkan pertandingan yang belum dimulai.
 *
 * Penyelenggara (host/pembuat) ATAU peserta terkonfirmasi boleh membatalkan
 * selama jadwal pertandingan belum lewat. Pertandingan yang sudah berjalan
 * atau sudah memiliki hasil tidak dapat dibatalkan; alurnya harus lewat
 * sanggahan/admin.
 */
export async function cancelOpenMatch(
  matchId: string,
  userId: string,
  reason?: string
): Promise<void> {
  const supabase = createClient();

  const { data: match, error: matchError } = await supabase
    .from("matches")
    .select("id, organizer_id, status, match_date, start_time, title")
    .eq("id", matchId)
    .maybeSingle();

  if (matchError) throw new Error(toUserMessage(matchError, "Pertandingan gagal dibatalkan."));
  if (!match) throw new Error("Pertandingan tidak ditemukan.");

  const status = normalizeStatus(match.status);
  if (status === "cancelled") throw new Error("Pertandingan ini sudah dibatalkan.");
  if (status === "confirmed" || status === "completed" || status === "pending") {
    throw new Error(
      "Hasil pertandingan sudah masuk. Pembatalan hanya bisa lewat admin setelah sanggahan."
    );
  }

  const start = matchStartInstant(match.match_date, match.start_time);
  if (start && start.getTime() <= Date.now()) {
    throw new Error("Pertandingan sudah dimulai sehingga tidak dapat dibatalkan.");
  }

  const isOrganizer = match.organizer_id === userId;
  let isParticipant = false;
  if (!isOrganizer) {
    const { data: participant } = await supabase
      .from("match_participants")
      .select("id, metadata")
      .eq("match_id", matchId)
      .eq("user_id", userId)
      .maybeSingle();
    isParticipant =
      Boolean(participant) &&
      isActiveParticipantStatus(asParticipantMetadata(participant?.metadata).status);
  }

  if (!isOrganizer && !isParticipant) {
    throw new Error("Hanya penyelenggara atau peserta yang dapat membatalkan pertandingan.");
  }

  // Only organizers may update matches under RLS, so a participant needs the
  // admin client to record the cancellation.
  const writer = isOrganizer ? supabase : (createAdminClient() ?? supabase);
  const { data, error } = await writer
    .from("matches")
    .update({
      status: "cancelled",
      cancellation_reason:
        reason?.trim() ||
        (isOrganizer
          ? "Dibatalkan oleh penyelenggara pertandingan."
          : "Dibatalkan oleh peserta pertandingan."),
      cancelled_at: new Date().toISOString(),
      cancelled_by: userId,
    })
    .eq("id", matchId)
    .select("id");

  if (error) {
    logError("match.cancel", error, { matchId, userId });
    throw new Error(toUserMessage(error, "Pertandingan gagal dibatalkan."));
  }
  if (!data || data.length === 0) {
    throw new Error("Pertandingan tidak dapat dibatalkan.");
  }
}

export async function cancelTournamentMatchAsAdmin(
  matchId: string,
  adminUserId: string,
  reason?: string
): Promise<void> {
  const supabase = createAdminClient();
  if (!supabase) {
    throw new Error("Supabase service role is not configured.");
  }

  const { data, error } = await supabase
    .from("matches")
    .update({
      status: "cancelled",
      cancellation_reason: reason?.trim() || "Dibatalkan oleh admin turnamen.",
      cancelled_at: new Date().toISOString(),
      cancelled_by: adminUserId,
    })
    .eq("id", matchId)
    .not("tournament_id", "is", null)
    .select("id");

  if (error) {
    logError("match.cancel.admin", error, { matchId, adminUserId });
    throw new Error(toUserMessage(error, "Pertandingan gagal dibatalkan."));
  }
  if (!data || data.length === 0) {
    throw new Error("Pertandingan turnamen tidak ditemukan atau tidak dapat dibatalkan.");
  }
}

const MATCH_SELECT =
  "id, title, description, court_id, community_id, organizer_id, match_date, start_time, duration_minutes, max_players, current_players, status, metadata, is_ranked, is_challenge, is_private, created_at, tennis_courts(name, address), match_participants(id, match_id, user_id, is_organizer, team, metadata, joined_at, confirmed_at, left_at)";

type MatchCommunity = {
  id: string;
  name: string;
  admin_id: string | null;
  logo_key: string | null;
  logo_updated_at: string | null;
};

async function loadMatchCommunities(matches: MatchRow[]): Promise<{
  byId: Map<string, MatchCommunity>;
  byAdmin: Map<string, MatchCommunity>;
}> {
  const supabase = createClient();
  const communityIds = Array.from(
    new Set(matches.map((match) => match.community_id).filter(Boolean))
  ) as string[];
  const organizerIds = Array.from(
    new Set(matches.map((match) => match.organizer_id))
  );

  const byId = new Map<string, MatchCommunity>();
  const byAdmin = new Map<string, MatchCommunity>();

  // Kedua pembacaan tidak saling bergantung: jalankan bersamaan.
  const [byIdResult, byAdminResult] = await Promise.all([
    communityIds.length > 0
      ? supabase
          .from("communities")
          .select("id, name, admin_id, logo_key, logo_updated_at")
          .in("id", communityIds)
      : Promise.resolve({ data: [] as MatchCommunity[], error: null }),
    organizerIds.length > 0
      ? supabase
          .from("communities")
          .select("id, name, admin_id, logo_key, logo_updated_at")
          .in("admin_id", organizerIds)
      : Promise.resolve({ data: [] as MatchCommunity[], error: null }),
  ]);

  if (byIdResult.error) {
    logError("match.communities.by_id", byIdResult.error, { communityIds });
  }
  for (const community of (byIdResult.data ?? []) as MatchCommunity[]) {
    byId.set(community.id, community);
  }

  if (byAdminResult.error) {
    logError("match.communities.by_admin", byAdminResult.error, { organizerIds });
  }
  for (const community of (byAdminResult.data ?? []) as MatchCommunity[]) {
    if (community.admin_id) byAdmin.set(community.admin_id, community);
  }

  return { byId, byAdmin };
}

function resolveMatchCommunity(
  match: MatchRow,
  communities: { byId: Map<string, MatchCommunity>; byAdmin: Map<string, MatchCommunity> }
): MatchCommunity | null {
  // Hanya komunitas yang benar-benar terpasang (matches.community_id) yang
  // dihitung. Fallback ke komunitas milik penyelenggara membuat pertandingan
  // tampak terhubung padahal panel pemain komunitas membacanya dari kolom ini.
  if (match.community_id) {
    return communities.byId.get(match.community_id) ?? null;
  }
  return null;
}

async function hydrateMatches(matches: MatchRow[]): Promise<OpenMatchDetail[]> {
  if (matches.length === 0) return [];

  // Participants arrive embedded in the match query (single round trip). Group
  // them per match so a card only counts and shows its own roster.
  const participantsByMatch = new Map<string, ParticipantRow[]>();
  const allParticipants: ParticipantRow[] = [];

  for (const match of matches) {
    const roster = ((match.match_participants ?? []) as ParticipantRow[]).filter(
      (participant) => participant.match_id === match.id
    );
    participantsByMatch.set(match.id, roster);
    allParticipants.push(...roster);
  }

  const profileIds = [
    ...allParticipants.map((p) => p.user_id),
    ...matches.map((m) => m.organizer_id),
  ];
  // Dua pembacaan batch ini independen: jalankan bersamaan agar kartu
  // pertandingan hanya menunggu satu putaran jaringan, bukan dua.
  const [profileMap, communities] = await Promise.all([
    getProfilesForUsers(profileIds),
    loadMatchCommunities(matches),
  ]);

  return matches.map((m) =>
    buildMatchDetail(
      m,
      participantsByMatch.get(m.id) ?? [],
      profileMap,
      resolveMatchCommunity(m, communities)
    )
  );
}

export interface ExpireStaleMatchesSummary {
  expired: number;
  matchIds: string[];
}

/**
 * Cron entry point: closes matches that never reached a terminal state more
 * than the grace period after their scheduled start. `confirmed` matches are
 * final history and are never touched (the old `completed` status was merged
 * into `confirmed` by migration 00048b).
 *
 * The RPC is service-role only, idempotent, and skips matches that still have a
 * pending/confirmed result or an open dispute.
 */
export async function expireStaleMatches(
  limit = 200,
  graceDays = 7
): Promise<ExpireStaleMatchesSummary> {
  const admin = createAdminClient();
  if (!admin) throw new Error("Konfigurasi server admin belum lengkap.");

  const { data, error } = await admin.rpc("expire_stale_matches", {
    p_limit: limit,
    p_grace_days: graceDays,
  });
  if (error) throw new Error(error.message);

  const matchIds = ((data ?? []) as unknown[]).filter(
    (id): id is string => typeof id === "string"
  );
  return { expired: matchIds.length, matchIds };
}

/**
 * Menandai ajakan sparring yang jadwalnya sudah lewat sebagai `expired`.
 *
 * Dipanggil dari cron (service role) dan saat daftar pertandingan dibaca.
 * Best effort: kegagalan pembersihan tidak boleh menggagalkan halaman, karena
 * status kedaluwarsa juga diperiksa ulang saat pemain mencoba menerima.
 *
 * Sapuan ini melakukan satu RPC tulis ke database, jadi jalur baca hanya
 * menjalankannya sesekali (lihat `EXPIRE_SWEEP_INTERVAL_MS`) alih-alih pada
 * setiap kunjungan halaman. Cron memakai `force: true` agar tetap menyapu
 * sesuai jadwal.
 */
export async function syncExpiredChallenges(
  limit = 100,
  options: { force?: boolean } = {}
): Promise<void> {
  const now = Date.now();
  if (!options.force && now - lastExpireSweepAt < EXPIRE_SWEEP_INTERVAL_MS) return;
  // Tandai lebih dulu supaya permintaan paralel tidak menembak RPC bersamaan.
  lastExpireSweepAt = now;

  try {
    const admin = createAdminClient();
    if (!admin) return;
    const { data, error } = await admin.rpc("expire_stale_challenges", { p_limit: limit });
    if (error) {
      logError("match.challenge.expire", error);
      return;
    }

    const expiredIds = ((data ?? []) as unknown[]).filter(
      (id): id is string => typeof id === "string"
    );
    if (expiredIds.length === 0) return;

    // Beri tahu pembuat ajakan sparring yang kedaluwarsa. Best effort: kegagalan
    // notifikasi tidak boleh mengganggu halaman yang sedang dibaca.
    const { data: expiredMatches } = await admin
      .from("matches")
      .select("id, organizer_id, title")
      .in("id", expiredIds);

    await Promise.all(
      ((expiredMatches ?? []) as { id: string; organizer_id: string; title: string | null }[]).map(
        (match) =>
          notifyChallengeExpired(match.organizer_id, match.id, match.title ?? "Ajakan Sparring").catch(
            (notifyError) =>
              logError("match.challenge.expire.notify", notifyError, { matchId: match.id })
          )
      )
    );
  } catch (error) {
    logError("match.challenge.expire", error);
  }
}

export interface OpenMatchFilters {
  /** Tanggal pertandingan (YYYY-MM-DD). Kosong = semua tanggal mendatang. */
  date?: string | null;
  /**
   * Batas tanggal terakhir (YYYY-MM-DD), inklusif. Dipakai pemilih hari di
   * /matches yang hanya memuat hari ini sampai 12 hari ke depan.
   */
  endDate?: string | null;
  /** Batas bawah MPR yang dicari; match ditampilkan bila rentangnya beririsan. */
  minRating?: number | null;
  /** Batas atas MPR yang dicari; match ditampilkan bila rentangnya beririsan. */
  maxRating?: number | null;
  /**
   * Sertakan pertandingan yang sudah penuh. Default `false`: daftar tersedia
   * hanya menampilkan laga yang masih punya slot. Diisi `true` hanya oleh
   * filter eksplisit "tampilkan yang penuh".
   */
  includeFull?: boolean;
}

/**
 * Returns matches for the available-match list (/matches).
 *
 * By default only matches with open slots are returned: matches whose effective
 * status is `full` (derived from the confirmed roster, see `hydrateMatches`) are
 * excluded. Pass `includeFull: true` to also show full matches (opt-in filter).
 */
export async function getOpenMatches(
  limit = 50,
  filters: OpenMatchFilters = {}
): Promise<OpenMatchDetail[]> {
  await syncExpiredChallenges();
  const supabase = createClient();

  let query = supabase
    .from("matches")
    .select(MATCH_SELECT)
    .in("status", ["open", "full"])
    .gte("match_date", todayInPlatformTimeZone());

  const date = (filters.date ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    query = query.eq("match_date", date);
  }

  const endDate = (filters.endDate ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    query = query.lte("match_date", endDate);
  }

  const fetchLimit = Math.min(Math.max(limit * 2, limit), 200);
  const { data: matches, error } = await query
    .order("match_date", { ascending: true })
    .order("start_time", { ascending: true })
    .limit(fetchLimit);

  if (error) {
    logError("match.list", error);
    throw new Error(toUserMessage(error, "Gagal memuat pertandingan."));
  }

  // Pertandingan seed/uji (metadata.seed = "dummy") tidak pernah tampil di
  // daftar publik — termasuk saat filter "tampilkan yang penuh" aktif. Laga
  // seperti ini tetap ada di riwayat, manajemen host, dan aktivitas pemain.
  const realMatches = filterSeedMatches((matches ?? []) as unknown as MatchRow[]);
  const hydrated = await hydrateMatches(realMatches);
  const nowMs = Date.now();
  const upcoming = hydrated.filter((match) => isUpcomingMatch(match, nowMs));
  // Pertandingan penuh tidak tampil di daftar tersedia secara default; hanya
  // muncul bila filter eksplisit "tampilkan yang penuh" aktif. Status efektif
  // dipakai (bukan status tersimpan) supaya laga `full` yang kebetulan sudah
  // ada slot tetap terlihat sebagai tersedia.
  const visible = filterAvailableListing(upcoming, { includeFull: filters.includeFull });
  return filterByRatingRange(visible, filters.minRating, filters.maxRating).slice(0, limit);
}

/**
 * Mengembalikan true bila waktu mulai pertandingan belum lewat di zona waktu
 * platform (WITA). Pertandingan hari ini yang jam mulainya sudah lewat tidak
 * lagi ditampilkan di daftar /matches.
 */
function isUpcomingMatch(match: OpenMatchDetail, nowMs: number): boolean {
  const startIso = toPlatformIsoString(match.matchDate, match.startTime);
  if (!startIso) return match.matchDate >= todayInPlatformTimeZone();
  return Date.parse(startIso) > nowMs;
}

/**
 * Menyaring daftar pertandingan berdasarkan rentang MPR yang dipilih pemain.
 * Pertandingan tanpa batas rating selalu lolos.
 */
function filterByRatingRange(
  matches: OpenMatchDetail[],
  minRating: number | null | undefined,
  maxRating: number | null | undefined
): OpenMatchDetail[] {
  const wantMin = Number(minRating);
  const wantMax = Number(maxRating);
  const hasMin = Number.isFinite(wantMin) && wantMin > 0;
  const hasMax = Number.isFinite(wantMax) && wantMax > 0;
  if (!hasMin && !hasMax) return matches;

  const low = hasMin ? wantMin : 0;
  const high = hasMax ? wantMax : 9999;
  return matches.filter((match) => match.minRating <= high && match.maxRating >= low);
}

export interface MyMatchOptions {
  /** Sertakan ajakan sparring yang belum dijawab (status partisipan `invited`). */
  includeInvited?: boolean;
  /** Sertakan pertandingan yang sudah lewat/selesai (riwayat). */
  includePast?: boolean;
}

/**
 * Returns matches the given player is involved in.
 *
 * Default (no options) keeps the dashboard behaviour: upcoming, active matches
 * only. The "Pertandingan Saya" page opts into invites and past history.
 */
export async function getMyMatches(
  userId: string,
  limit = 10,
  options: MyMatchOptions = {}
): Promise<OpenMatchDetail[]> {
  await syncExpiredChallenges();
  const supabase = createClient();

  const { data: participations, error: participationError } = await supabase
    .from("match_participants")
    .select("match_id, metadata")
    .eq("user_id", userId)
    .limit(200);

  if (participationError) {
    logError("match.mine.participants", participationError, { userId });
    throw new Error(toUserMessage(participationError, "Gagal memuat pertandingan Anda."));
  }

  // Status permohonan slot tetap disimpan agar "Pertandingan Saya" dapat
  // menampilkan permohonan yang masih menunggu atau ditolak. Sebelumnya ketiga
  // status itu dibuang, sehingga pemain tidak pernah tahu hasil permohonannya.
  type ParticipationStatus = NonNullable<OpenMatchDetail["viewerParticipationStatus"]>;
  const participationRank: Record<ParticipationStatus, number> = {
    confirmed: 5,
    pending: 4,
    rejected: 3,
    invited: 2,
    declined: 1,
    cancelled: 0,
  };
  const participationStatus = new Map<string, ParticipationStatus>();
  const inactiveStatuses = new Set(["cancelled", "declined"]);

  for (const row of participations ?? []) {
    const status = asParticipantMetadata(row.metadata).status ?? "confirmed";
    if (inactiveStatuses.has(status)) continue;
    if (status === "invited" && options.includeInvited !== true) continue;
    const normalized: ParticipationStatus =
      status === "pending" ||
      status === "rejected" ||
      status === "invited" ||
      status === "confirmed"
        ? status
        : "confirmed";
    const existing = participationStatus.get(row.match_id);
    if (!existing || participationRank[normalized] > participationRank[existing]) {
      participationStatus.set(row.match_id, normalized);
    }
  }

  const matchIds = Array.from(participationStatus.keys());

  const statuses = options.includePast
    ? [
        "open",
        "full",
        "in_progress",
        "pending",
        "confirmed",
        "disputed",
        "rejected",
        "completed",
        "cancelled",
        "expired",
        "declined",
      ]
    : ["open", "full", "in_progress", "pending"];

  const buildQuery = () => {
    let query = supabase
      .from("matches")
      .select(MATCH_SELECT)
      .in("status", statuses);

    if (!options.includePast) {
      query = query.gte("match_date", todayInPlatformTimeZone());
    }

    return query
      .order("match_date", { ascending: !options.includePast })
      .order("start_time", { ascending: !options.includePast })
      .limit(limit);
  };

  // Dua sumber: match tempat pengguna terlibat (termasuk permohonan pending/
  // ditolak) dan match yang ia buat sebagai host, walaupun host tidak ikut
  // bermain sehingga tidak punya baris peserta.
  const organizerResult = await buildQuery().eq("organizer_id", userId);
  const participationResult =
    matchIds.length > 0 ? await buildQuery().in("id", matchIds) : { data: [], error: null };

  const error = organizerResult.error ?? participationResult.error;
  if (error) {
    logError("match.mine", error, { userId });
    throw new Error(toUserMessage(error, "Gagal memuat pertandingan Anda."));
  }

  const byId = new Map<string, MatchRow>();
  for (const row of [
    ...((participationResult.data ?? []) as unknown as MatchRow[]),
    ...((organizerResult.data ?? []) as unknown as MatchRow[]),
  ]) {
    byId.set(row.id, row);
  }

  const direction = options.includePast ? 1 : -1;
  const matches = Array.from(byId.values())
    .sort((a, b) => {
      const left = `${a.match_date} ${a.start_time}`;
      const right = `${b.match_date} ${b.start_time}`;
      return direction * left.localeCompare(right);
    })
    .slice(0, limit);

  const hydrated = await hydrateMatches(matches);
  return hydrated.map((match) => ({
    ...match,
    viewerParticipationStatus: participationStatus.get(match.id) ?? null,
  }));
}

/**
 * Returns one match detail. Must be called from a server context.
 */
export async function getMatchDetail(matchId: string): Promise<OpenMatchDetail | null> {
  const supabase = createClient();

  const { data: match, error } = await supabase
    .from("matches")
    .select(MATCH_SELECT)
    .eq("id", matchId)
    .maybeSingle();

  if (error) {
    logError("match.detail", error, { matchId });
    throw new Error(toUserMessage(error, "Gagal memuat pertandingan."));
  }
  if (!match) return null;

  const matchRow = match as unknown as MatchRow;
  const participants = (matchRow.match_participants ?? []) as ParticipantRow[];

  const profileIds = [...participants.map((p) => p.user_id), matchRow.organizer_id];
  const profileMap = await getProfilesForUsers(profileIds);
  const communities = await loadMatchCommunities([matchRow]);

  return buildMatchDetail(
    matchRow,
    participants,
    profileMap,
    resolveMatchCommunity(matchRow, communities)
  );
}

type MatchRow = {
  id: string;
  title: string;
  description: string | null;
  court_id: string | null;
  community_id: string | null;
  organizer_id: string;
  match_date: string;
  start_time: string;
  duration_minutes: number | null;
  max_players: number | null;
  current_players: number | null;
  status: string | null;
  metadata: unknown;
  is_ranked: boolean | null;
  is_challenge: boolean | null;
  is_private: boolean | null;
  created_at: string;
  tennis_courts: { name: string; address: string } | { name: string; address: string }[] | null;
  match_participants?: ParticipantRow[] | null;
};

type ParticipantRow = {
  id: string;
  match_id: string;
  user_id: string;
  is_organizer: boolean | null;
  team: number | null;
  metadata: unknown;
  joined_at: string | null;
  confirmed_at: string | null;
  /** Terisi bila peserta sudah keluar/dihapus dari pertandingan. */
  left_at?: string | null;
};

type ProfileMap = Map<string, { full_name: string | null; avatar_url: string | null; gender: string | null; rating: number; total_exp: number }>;

function buildMatchDetail(
  match: MatchRow,
  participants: ParticipantRow[],
  profileMap: ProfileMap,
  community: MatchCommunity | null
): OpenMatchDetail {
  const meta = asMetadata(match.metadata);
  const category = normalizeCategory(meta.category ?? "mens_singles");
  const court = Array.isArray(match.tennis_courts) ? match.tennis_courts[0] : match.tennis_courts;
  // Sesi coaching hanya memuat 1 pemain, jadi kapasitasnya tidak boleh memakai
  // angka kategori (2/4). `match_kind` tersimpan di metadata untuk semua match
  // Phase 2 dan di kolom tersendiri pada match baru.
  const maxPlayers = capacityForMatch(match.max_players, logicalPlayerCap(meta, category));

  const rawAll = participants
    .filter(
      (p) =>
        // Peserta yang sudah keluar/dihapus host tidak lagi tampil di susunan.
        !p.left_at &&
        (p.is_organizer || isActiveParticipantStatus(asParticipantMetadata(p.metadata).status))
    )
    .map((p) => {
      const profile = profileMap.get(p.user_id);
      const participantMeta = asParticipantMetadata(p.metadata);
      const isOrganizer = Boolean(p.is_organizer) || p.user_id === match.organizer_id;
      return {
        id: p.id,
        userId: p.user_id,
        fullName: profile?.full_name || "Pemain",
        avatarUrl: profile?.avatar_url ?? null,
        gender: profile?.gender ?? null,
        rating: profile?.rating ?? MPR_STARTING_RATING,
        totalExp: profile?.total_exp ?? 0,
        isOrganizer,
        status:
          participantMeta.status === "pending"
            ? "pending"
            : participantMeta.status === "rejected"
            ? "rejected"
            : participantMeta.status === "invited"
            ? "invited"
            : participantMeta.status === "declined"
            ? "declined"
            : participantMeta.status === "cancelled"
            ? "cancelled"
            : "confirmed",
        team: (isOrganizer ? 1 : p.team === 2 ? 2 : p.team === 1 ? 1 : 2) as 1 | 2,
      } satisfies MatchParticipantInfo;
    });

  // Singles: when the organizer plays, they are side 1 and the opponent is
  // side 2. Tournament matches created by an admin have no organizer
  // participant, so the stored team assignment is authoritative.
  const organizerPlays = participants.some(
    (participant) => participant.is_organizer || participant.user_id === match.organizer_id
  );
  const all = rawAll.map((p) => {
    if (
      organizerPlays &&
      maxPlayers <= 2 &&
      p.status === "confirmed" &&
      !p.isOrganizer &&
      p.userId !== match.organizer_id
    ) {
      return { ...p, team: 2 as 1 | 2 };
    }
    if (p.isOrganizer || p.userId === match.organizer_id) {
      return { ...p, isOrganizer: true, team: 1 as 1 | 2 };
    }
    return p;
  });

  const confirmed = all.filter((p) => p.status === "confirmed");
  const pending = all.filter((p) => p.status === "pending");
  const invited = all.filter((p) => p.status === "invited");
  // The host shown on the card must be the match creator, never a participant
  // from another match or a player who merely joined.
  const organizerParticipant =
    all.find((p) => p.userId === match.organizer_id) ??
    confirmed.find((p) => p.userId === match.organizer_id);
  const organizerProfile = profileMap.get(match.organizer_id);
  const resolvedOrganizerName =
    (organizerParticipant?.fullName && organizerParticipant.fullName !== "Pemain"
      ? organizerParticipant.fullName
      : organizerProfile?.full_name && organizerProfile.full_name !== "Pemain"
      ? organizerProfile.full_name
      : null) || "Pemain";
  const organizerName = resolvedOrganizerName;
  const organizerRating =
    organizerParticipant?.rating ?? organizerProfile?.rating ?? null;
  const organizerTotalExp =
    organizerParticipant?.totalExp ?? organizerProfile?.total_exp ?? null;
  const organizerAvatarUrl =
    organizerParticipant?.avatarUrl ?? organizerProfile?.avatar_url ?? null;

  // Host/organizer must always be Side 1 (Team A). Normalize display order for clarity.
  const sideSorted = [...confirmed].sort((a, b) => {
    const aSide = a.userId === match.organizer_id || a.isOrganizer ? 1 : a.team;
    const bSide = b.userId === match.organizer_id || b.isOrganizer ? 1 : b.team;
    if (aSide !== bSide) return aSide - bSide;
    return a.fullName.localeCompare(b.fullName);
  });

  // Counts are derived from confirmed participant rows so that a player who
  // accepts their own invite is reflected immediately.
  // `participants` includes pending and invited rows, so the naive
  // `confirmed.length` would mark a match full while a request is still
  // awaiting approval. Count only the actual confirmed roster.
  const confirmedCount = participants.length > 0
    ? confirmed.length
    : (() => {
        const data = (match as unknown as { match_participants?: { is_organizer?: boolean; metadata?: unknown }[] })
          .match_participants;
        if (Array.isArray(data) && data.length > 0) {
          return data.filter(
            (row) => row.is_organizer || asParticipantMetadata(row.metadata).status === "confirmed"
          ).length;
        }
        return match.current_players ?? 0;
      })();
  const currentPlayers = confirmedCount;
  const availableSlots = Math.max(0, maxPlayers - currentPlayers);
  const storedStatus = normalizeStatus(match.status);
  const status: MatchStatus =
    storedStatus === "open" && availableSlots === 0
      ? "full"
      : storedStatus === "full" && availableSlots > 0
        ? "open"
        : storedStatus;

  return {
    id: match.id,
    title: match.title,
    description: match.description,
    courtId: match.court_id,
    courtName:
      court?.name ||
      (typeof meta.court_name === "string" && meta.court_name.trim()) ||
      (meta.court_tbd === true ? "Lapangan belum ditentukan" : "Lapangan tidak diketahui"),
    courtTbd: meta.court_tbd === true,
    meetFeePerPlayer:
      meta.meet_fee_per_player !== null &&
      meta.meet_fee_per_player !== undefined &&
      Number.isFinite(Number(meta.meet_fee_per_player))
        ? Number(meta.meet_fee_per_player)
        : null,
    courtAddress:
      court?.address ||
      (typeof meta.court_address === "string" && meta.court_address.trim()) ||
      [typeof meta.court_city === "string" ? meta.court_city : null, typeof meta.court_province === "string" ? meta.court_province : null]
        .filter(Boolean)
        .join(", "),
    province: typeof meta.court_province === "string" ? meta.court_province : null,
    cityName: typeof meta.court_city === "string" ? meta.court_city : null,
    organizerId: match.organizer_id,
    organizerName,
    organizerRating,
    organizerTotalExp,
    organizerAvatarUrl,
    communityId: community?.id ?? null,
    communityName: community?.name ?? null,
    communityLogoUrl: resolveCommunityLogoUrl(community),
    matchDate: match.match_date,
    startTime: match.start_time,
    endTime:
      typeof meta.end_time === "string" && meta.end_time.trim()
        ? meta.end_time
        : (() => {
            const computed = addMinutesToTime(match.start_time, match.duration_minutes ?? 90);
            return computed ? `${computed}:00` : null;
          })(),
    durationMinutes: match.duration_minutes ?? 90,
    openSlots:
      meta.open_slots !== null && meta.open_slots !== undefined && Number.isFinite(Number(meta.open_slots))
        ? Number(meta.open_slots)
        : null,
    category,
    categoryLabel:
      meta.match_kind === "coaching"
        ? "Coaching / Latihan"
        : MATCH_CATEGORY_LABELS[category],
    matchKind:
      meta.match_kind === "double" || meta.match_kind === "coaching"
        ? meta.match_kind
        : "single",
    gender:
      meta.gender === "male" || meta.gender === "female" || meta.gender === "mixed"
        ? meta.gender
        : "any",
    hostRole: meta.host_role === "host_only" ? "host_only" : "host_and_play",
    format: meta.format === "mexicano" ? "mexicano" : "standard",
    fixedPartnerUserId:
      typeof meta.fixed_partner_user_id === "string" && meta.fixed_partner_user_id.trim()
        ? meta.fixed_partner_user_id
        : null,
    fixedPartnerPairs: normalizeStoredFixedPairs(meta.fixed_partner_pairs),
    rematchWarning:
      typeof meta.rematch_warning === "string" && meta.rematch_warning.trim()
        ? meta.rematch_warning
        : null,
    umpireOption: meta.umpire_option === "dengan_wasit" ? "dengan_wasit" : "tanpa_wasit",
    umpireName: meta.umpire_name ?? null,
    minRating: Number(meta.min_rating ?? 0),
    maxRating: Number(meta.max_rating ?? MPR_MAX_RATING),
    maxPlayers,
    currentPlayers,
    availableSlots,
    status,
    isRanked: Boolean(match.is_ranked),
    isChallenge: Boolean(match.is_challenge),
    isPrivate: Boolean(match.is_private) || meta.match_type === "private",
    raceToScore: Number(meta.race_to ?? DEFAULT_RACE_TO_SCORE),
    courtSwitchAt: Number(meta.court_switch_at ?? DEFAULT_COURT_SWITCH_AT),
    courtSwapped: Boolean(meta.court_swapped),
    participants: sideSorted,
    pendingRequests: pending,
    invitedPlayers: invited,
    groupPhotoUrl: (() => {
      const photo = readGroupPhoto(meta);
      return photo ? publicMatchGroupPhotoUrl(photo.path) || null : null;
    })(),
    createdAt: match.created_at,
  };
}
