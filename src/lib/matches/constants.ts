export type MatchCategory =
  | "mens_singles"
  | "womens_singles"
  | "mens_doubles"
  | "womens_doubles"
  | "mixed_doubles";

export type MatchType = "private" | "open";

/** Jenis pertandingan yang dibuat host (Phase 2). */
export type MatchKind = "single" | "double" | "coaching";

/** Batas gender peserta yang dipilih host saat membuat pertandingan. */
export type MatchGender = "male" | "female" | "mixed" | "any";

/** Apakah host ikut bermain atau hanya mengelola pertandingan. */
export type HostRole = "host_and_play" | "host_only";

/** Aturan pengulangan jadwal pertandingan host. */
export interface MatchRepeat {
  weekly: boolean;
  /** 1 = Senin ... 7 = Minggu. Kosong bila memakai pengulangan mingguan. */
  daysOfWeek: number[];
  /** Jumlah pertemuan yang dibuat (1-52). */
  occurrences: number;
}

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
  /** Lapangan belum ditentukan (To Be Determined). */
  courtTbd?: boolean;
  /** Biaya pertemuan per pemain dalam rupiah; null/undefined bila tidak diisi. */
  meetFeePerPlayer?: number | null;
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
  /** Open Match ganda: partner host dikunci sejak pembuatan match. */
  fixedPartner?: boolean;
  /** Open Match ganda: beberapa pasangan dikunci sejak pembuatan match. */
  fixedPartnerPairs?: string[][];
  tournamentId?: string | null;
  team1UserIds?: string[];
  team2UserIds?: string[];
  /** Number of open slots advertised for an open match. */
  openSlots?: number;
  /**
   * Ajakan sparring pribadi: sparring yang dipilih tidak otomatis terkonfirmasi, tetapi
   * menunggu terima/tolak lewat alur undangan yang sudah ada. Default false
   * (sparring langsung terkonfirmasi) agar alur host lama tidak berubah.
   */
  inviteOpponent?: boolean;
  /** Komunitas tempat pertandingan dibuat; hanya komunitas yang diikuti pembuat. */
  communityId?: string | null;
  /** Phase 2: jenis pertandingan yang dipilih host (tunggal/ganda/coaching). */
  matchKind?: MatchKind;
  /** Phase 2: batas gender peserta. */
  gender?: MatchGender;
  /** Phase 2: host ikut bermain atau hanya mengelola. */
  hostRole?: HostRole;
  /** Phase 2: format pertandingan — standar atau mexicano (rotasi). */
  format?: "standard" | "mexicano";
  /** Phase 2: aktifkan "Carikan Sparring" (undangan otomatis sesuai rentang MPR). */
  matchFinder?: boolean;
  /** Phase 2: pengulangan jadwal (hari tertentu atau mingguan). */
  repeat?: MatchRepeat;
  /** Phase 2: rangkaian pertandingan berulang yang menaungi match ini. */
  seriesId?: string | null;
  /**
   * Phase 2: privasi pertandingan terpisah dari `matchType`. Pertandingan "host
   * hanya mengelola" selalu bertipe `open` (slot harus dapat diajukan) tetapi
   * tetap bisa disembunyikan dari daftar terbuka lewat flag ini.
   */
  isPrivate?: boolean;
}

export interface MatchParticipantInfo {
  id: string;
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  gender: string | null;
  rating: number;
  showRating?: boolean;
  /** Total EXP pemain (Player EXP & Level, terpisah dari MPR). */
  totalExp?: number | null;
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
  /** True bila lapangan sengaja dibiarkan belum ditentukan (TBD). */
  courtTbd?: boolean;
  /** Biaya pertemuan per pemain (rupiah); null bila tidak diisi. */
  meetFeePerPlayer?: number | null;
  province?: string | null;
  cityName?: string | null;
  organizerId: string;
  organizerName: string;
  /** Rating MPR penyelenggara; null bila tidak diketahui. */
  organizerRating?: number | null;
  /** Total EXP penyelenggara (Player EXP & Level, terpisah dari MPR). */
  organizerTotalExp?: number | null;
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
  /** Phase 2: jenis pertandingan yang dipilih host. */
  matchKind?: MatchKind;
  /** Phase 2: batas gender peserta. */
  gender?: MatchGender;
  /** Phase 2: host ikut bermain atau hanya mengelola. */
  hostRole?: HostRole;
  /** Format pertandingan: standar (2 tim) atau mexicano (rotasi). */
  format?: "standard" | "mexicano";
  /** Open Match ganda dengan partner host yang dikunci sejak pembuatan. */
  fixedPartnerUserId?: string | null;
  /** Open Match ganda: daftar pasangan yang dikunci sejak pembuatan. */
  fixedPartnerPairs?: string[][] | null;
  /** Peringatan non-blokir, mis. sparring yang sama sudah pernah dipertemukan. */
  rematchWarning?: string | null;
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
  /** True bila pertandingan dibuat sebagai ajakan sparring pribadi ke sparring tertentu. */
  isChallenge?: boolean;
  participants: MatchParticipantInfo[];
  pendingRequests: MatchParticipantInfo[];
  invitedPlayers: MatchParticipantInfo[];
  /** Foto bersama pertandingan (opsional, satu foto, URL publik). */
  groupPhotoUrl?: string | null;
  /**
   * Status keikutsertaan pengguna yang sedang melihat daftar "Pertandingan Saya".
   * Diisi hanya oleh getMyMatches; halaman detail tidak memakainya.
   */
  viewerParticipationStatus?:
    | "confirmed"
    | "pending"
    | "rejected"
    | "invited"
    | "declined"
    | "cancelled"
    | null;
  createdAt: string;
  raceToScore: number;
  courtSwitchAt: number;
  courtSwapped: boolean;
}

/** Saran format default: race to 6 poin, ganti sisi di 3 poin. Tidak divalidasi. */
export const DEFAULT_RACE_TO_SCORE = 6;
export const DEFAULT_COURT_SWITCH_AT = 3;

export const MATCH_CATEGORY_LABELS: Record<MatchCategory, string> = {
  mens_singles: "Tunggal Putra (Men's Singles)",
  womens_singles: "Tunggal Putri (Women's Singles)",
  mens_doubles: "Ganda Putra (Men's Doubles)",
  womens_doubles: "Ganda Putri (Women's Doubles)",
  mixed_doubles: "Ganda Campuran (Mixed Doubles)",
};

export const VALID_CATEGORIES = Object.keys(MATCH_CATEGORY_LABELS) as MatchCategory[];

/** Label pilihan host, dipakai form dan ringkasan (Bahasa Indonesia). */
export const MATCH_KIND_LABELS: Record<MatchKind, string> = {
  single: "Tunggal (1 vs 1)",
  double: "Ganda (2 vs 2)",
  coaching: "Coaching / Latihan",
};

export const MATCH_GENDER_LABELS: Record<MatchGender, string> = {
  male: "Laki-laki",
  female: "Perempuan",
  mixed: "Campuran",
  any: "Semua",
};

export const HOST_ROLE_LABELS: Record<HostRole, string> = {
  host_and_play: "Host ikut bermain",
  host_only: "Host hanya mengelola",
};
export const REPEAT_DAY_LABELS = [
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
] as const;

/** Pemain inti per jenis pertandingan (sesi coaching hanya 1 pemain). */
export function logicalPlayersForKind(kind: MatchKind): number {
  return kind === "double" ? 4 : kind === "coaching" ? 1 : 2;
}

/**
 * Kategori tersimpan (dipakai kapasitas & label daftar) diturunkan dari jenis
 * pertandingan dan batas gender yang dipilih host.
 */
export function categoryForHostMatch(kind: MatchKind, gender: MatchGender): MatchCategory {
  if (kind === "double") {
    if (gender === "female") return "womens_doubles";
    if (gender === "mixed") return "mixed_doubles";
    return "mens_doubles";
  }
  if (kind === "single" && gender === "female") return "womens_singles";
  return "mens_singles";
}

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