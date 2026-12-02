export function filledSlotIds(teamA: string[], teamB: string[]): string[];
export function selectablePlayers<T extends { id: string }>(
  options: T[],
  occupiedIds: string[],
  currentId: string
): T[];
export function findDuplicatePlayerId(ids: string[]): string | null;
export const DUPLICATE_PLAYER_MESSAGE: string;