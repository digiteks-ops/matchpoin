export type TournamentCategory = "mens_singles" | "mens_doubles" | "womens_doubles";

/** Kelas MPR yang dibentuk otomatis dari hasil pertandingan. */
export type TournamentClass = "beginner" | "intermediate";

export interface LeagueCategory {
  id: TournamentCategory;
  label: string;
  shortLabel: string;
  doubles: boolean;
  genderRule: "male" | "female";
  slug: string;
  eligibilityLabel: string;
}

export const LEAGUE_KEY: string;
export const LEAGUE_NAME: string;
export const LEAGUE_SEASON: string;
export const LEAGUE_START_DATE: string;
export const LEAGUE_END_DATE: string;
export const LEAGUE_MAIN_EVENT_START: string;
export const LEAGUE_MAIN_EVENT_END: string;
/** Periode pendaftaran liga: 1 - 31 Desember 2026. */
export const LEAGUE_REGISTRATION_OPEN: string;
export const LEAGUE_REGISTRATION_DEADLINE: string;
/** null = tanpa batas kuota. */
export const LEAGUE_QUOTA: number | null;
/** Jumlah peserta/tim teratas setiap kategori yang lolos ke Main Event. */
export const LEAGUE_MAIN_EVENT_SLOTS: number;
export const LEAGUE_CLASSES: TournamentClass[];
export const LEAGUE_CLASS_LABELS: Record<TournamentClass, string>;
/** Batas MPR kelas intermediate; di bawahnya beginner. */
export const LEAGUE_INTERMEDIATE_MIN_RATING: number;
export const LEAGUE_ELIGIBILITY_STATEMENT: string;

export function leagueClassOfRating(rating: number | string | null | undefined): TournamentClass;
export function leagueClassLabel(rating: number | string | null | undefined): string;
export function leagueTeamRating(
  ratings: Array<number | string | null | undefined> | null | undefined
): number | null;
export function leagueEligibilityStatement(): string;

export const LEAGUE_CATEGORIES: LeagueCategory[];

export function leagueCategory(category: string | null | undefined): LeagueCategory | null;
export function leagueCategoryLabel(category: string | null | undefined): string;