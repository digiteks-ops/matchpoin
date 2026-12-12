export interface HomeScheduleCard {
  id: string;
  href: string;
  tag: string;
  tone: "open" | "closed";
  title: string;
  category: string;
  host: string | null;
  date: string;
  time: string;
  court: string;
  ratingRange: string;
  players: string;
  playerCount: number;
}

export function clockLabel(value: unknown): string | null;
export function dateLabel(
  value: unknown
): { day: string; month: string; weekday: string; full: string } | null;
export function categoryLabel(category: unknown): string;
export function ratingRangeLabel(minRating: unknown, maxRating: unknown): string;
export function rosterOf(match: unknown): {
  active: Array<Record<string, unknown>>;
  confirmed: Array<Record<string, unknown>>;
  organizer: Record<string, unknown> | undefined;
};
export function participantsSummary(match: unknown): string;
export function buildScheduleCard(match: unknown, href: string): HomeScheduleCard;
export function selectScheduleCards(
  matches: unknown,
  options?: { limit?: number; now?: Date | string | number }
): HomeScheduleCard[];