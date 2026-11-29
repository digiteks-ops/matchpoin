export const PLAYER_NAME_FALLBACK: string;

export function playerNameBase(name: unknown): string;

export function formatRatingValue(
  rating: number | string | null | undefined
): number | null;

export function formatPlayerName(
  name: string | null | undefined,
  rating: number | string | null | undefined
): string;

export function formatPlayerNames(
  entries: Array<
    string | { name?: string | null; rating?: number | string | null } | null | undefined
  >,
  separator?: string
): string;

export function playerNameInitials(name: string | null | undefined): string;
