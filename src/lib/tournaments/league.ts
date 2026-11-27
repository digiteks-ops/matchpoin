// Kategori Liga Tennis Season 1 Makassar untuk kode aplikasi. Data dan aturannya
// ada di `league-core.mjs` supaya UI, API, dan test membaca satu sumber yang sama.
export {
  LEAGUE_CATEGORIES,
  LEAGUE_CLASSES,
  LEAGUE_CLASS_LABELS,
  LEAGUE_ELIGIBILITY_STATEMENT,
  LEAGUE_END_DATE,
  LEAGUE_INTERMEDIATE_MIN_RATING,
  LEAGUE_KEY,
  LEAGUE_MAIN_EVENT_END,
  LEAGUE_MAIN_EVENT_SLOTS,
  LEAGUE_MAIN_EVENT_START,
  LEAGUE_NAME,
  LEAGUE_QUOTA,
  LEAGUE_REGISTRATION_OPEN,
  LEAGUE_REGISTRATION_DEADLINE,
  LEAGUE_SEASON,
  LEAGUE_START_DATE,
  leagueCategory,
  leagueCategoryLabel,
  leagueClassLabel,
  leagueClassOfRating,
  leagueEligibilityStatement,
  leagueTeamRating,
} from "./league-core.mjs";

export type TournamentCategory = "mens_singles" | "mens_doubles" | "womens_doubles";

/** Kelas MPR yang dibentuk otomatis dari hasil pertandingan. */
export type TournamentClass = "beginner" | "intermediate";

export type { LeagueCategory } from "./league-core.mjs";