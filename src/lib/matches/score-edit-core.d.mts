export type ScoreDraftStatus = "idle" | "saving" | "saved" | "editing";

export function isScoreLocked(status: ScoreDraftStatus): boolean;
export function canEditScore(status: ScoreDraftStatus, savedMatchId: string | null): boolean;
export function canTypeScore(status: ScoreDraftStatus): boolean;
export function scoreButtonLabel(status: ScoreDraftStatus): string;