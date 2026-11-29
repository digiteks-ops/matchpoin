export type MatchCategory =
  | "mens_singles"
  | "womens_singles"
  | "mens_doubles"
  | "womens_doubles"
  | "mixed_doubles";

export type MatchType = "private" | "open";

export type UmpirePreference = "dengan_wasit" | "tanpa_wasit";

export type MatchStatus =
  | "open"
  | "full"
  | "in_progress"
  | "pending"
  | "confirmed"
  | "disputed"
  | "rejected"
  | "completed"
  | "cancelled"
  | "expired"
  | "declined";

/** Label status pertandingan yang dipakai bersama oleh dashboard, /matches, dan /matches/mine. */
export const MATCH_STATUS_LABELS: Record<MatchStatus, string> = {
  open: "Terbuka",
  full: "Penuh",
  in_progress: "Berlangsung",
  pending: "Menunggu Konfirmasi",
  confirmed: "Terkonfirmasi",
  disputed: "Disanggah",
  rejected: "Ditolak",
  completed: "Selesai",
  cancelled: "Dibatalkan",
  expired: "Kedaluwarsa",
  declined: "Ditolak",
};

export function matchStatusLabel(status: string | null | undefined): string {
  if (!status) return "-";
  return MATCH_STATUS_LABELS[status as MatchStatus] ?? status;
}

export interface CreateOpenMatchInput {
  title: string;
  description?: string;
  courtId?: string | null;
  courtName?: string;
  province?: string;
  cityName?: string;
  matchDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm:ss
  endTime?: string; // HH:mm:ss
  durationMinutes?: number;
  category: MatchCategory;
  matchType?: MatchType;
  umpireOption: UmpirePreference;
  umpireName?: string;
  minRating?: number;
  maxRating?: number;
  level?: string;
  reclubLink?: string;
  raceToScore?: number;
  courtSwitchAt?: number;
  partnerUserId?: string;
  opponentUserId?: string;
  opponentPartnerUserId?: string;
  tournamentId?: string | null;
  team1UserIds?: string[];
  team2UserIds?: string[];
  /** Number of open slots advertised for an open match. */
  openSlots?: number;
  /**
   * Tantangan pribadi: lawan yang dipilih tidak otomatis terkonfirmasi, tetapi
   * menunggu terima/tolak lewat alur undangan yang sudah ada. Default false
   * (lawan langsung terkonfirmasi) agar alur host lama tidak berubah.
   */
  inviteOpponent?: boolean;
  /** Komunitas tempat pertandingan dibuat; hanya komunitas yang diikuti pembuat. */
  communityId?: string | null;
}

export interface MatchParticipantInfo {
  id: string;
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  gender: string | null;
  rating: number;
  showRating?: boolean;
  isOrganizer: boolean;
  status: "confirmed" | "pending" | "rejected" | "invited" | "declined" | "cancelled";
  team?: 1 | 2;
}

export interface OpenMatchDetail {
  id: string;
  title: string;
  description: string | null;
  courtId: string | null;
  courtName: string;
  courtAddress: string;
  province?: string | null;
  cityName?: string | null;
  organizerId: string;
  organizerName: string;
  /** Rating MPR penyelenggara; null bila tidak diketahui. */
  organizerRating?: number | null;
  organizerAvatarUrl?: string | null;
  communityId?: string | null;
  communityName?: string | null;
  communityLogoUrl?: string | null;
  matchDate: string;
  startTime: string;
  endTime?: string | null;
  durationMinutes: number;
  openSlots?: number | null;
  category: MatchCategory;
  categoryLabel: string;
  umpireOption: UmpirePreference;
  umpireName: string | null;
  minRating: number;
  maxRating: number;
  maxPlayers: number;
  currentPlayers: number;
  availableSlots: number;
  status: MatchStatus;
  isPrivate?: boolean;
  /** Flag lama untuk kompatibilitas data; tidak lagi dipakai untuk MPR/UI. */
  isRanked: boolean;
  /** True bila pertandingan dibuat sebagai tantangan pribadi ke lawan tertentu. */
  isChallenge?: boolean;
  participants: MatchParticipantInfo[];
  pendingRequests: MatchParticipantInfo[];
  invitedPlayers: MatchParticipantInfo[];
  createdAt: string;
  raceToScore: number;
  courtSwitchAt: number;
  courtSwapped: boolean;
}

export const MATCH_CATEGORY_LABELS: Record<MatchCategory, string> = {
  mens_singles: "Tunggal Putra (Men's Singles)",
  womens_singles: "Tunggal Putri (Women's Singles)",
  mens_doubles: "Ganda Putra (Men's Doubles)",
  womens_doubles: "Ganda Putri (Women's Doubles)",
  mixed_doubles: "Ganda Campuran (Mixed Doubles)",
};

export const VALID_CATEGORIES = Object.keys(MATCH_CATEGORY_LABELS) as MatchCategory[];

/**
 * Number of players that actually play the match.
 */
export function logicalMaxPlayers(category: MatchCategory): number {
  return category.includes("singles") ? 2 : 4;
}

/**
 * Row capacity stored on matches.max_players.
 *
 * The database trigger increments matches.current_players for every
 * match_participants row, including pending join requests and invites, and a
 * check constraint keeps current_players <= max_players. Reserving headroom for
 * those rows keeps a single pending request from filling a singles match.
 */
export function maxParticipantRows(category: MatchCategory): number {
  return logicalMaxPlayers(category) + 2;
}

/**
 * Validates mixed doubles composition: each team must have at most 1 male and 1 female.
 */
export function validateMixedDoublesTeam(
  teamMembers: { gender: string | null | undefined }[]
): { valid: boolean; message?: string } {
  const males = teamMembers.filter((m) => m.gender === "male").length;
  const females = teamMembers.filter((m) => m.gender === "female").length;

  if (males > 1) {
    return { valid: false, message: "Tim Ganda Campuran maksimal memiliki 1 pemain putra." };
  }
  if (females > 1) {
    return { valid: false, message: "Tim Ganda Campuran maksimal memiliki 1 pemain putri." };
  }
  return { valid: true };
}