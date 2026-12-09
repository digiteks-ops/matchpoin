export const MATCH_LIST_WINDOW_DAYS: number;

export function addDaysToDate(value: unknown, days: unknown): string | null;

export interface DateStripDay {
  date: string;
  weekday: string;
  day: string;
  month: string;
  isToday: boolean;
}

export function buildDateStrip(
  today: unknown,
  options?: { days?: number }
): DateStripDay[];

export function matchListEndDate(today: unknown): string | null;
