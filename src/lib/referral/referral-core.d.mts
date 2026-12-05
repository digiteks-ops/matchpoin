export function normalizeReferralCode(value: unknown): string;
export function isReferralCode(value: unknown): boolean;
export function referralSignupPath(code: string | null | undefined): string;
export function referralSignupUrl(origin: string | null | undefined, code: string | null | undefined): string;
export function referralJoinPath(
  code: string | null | undefined,
  options?: { autoJoin?: boolean }
): string;
export function referralJoinUrl(
  origin: string | null | undefined,
  code: string | null | undefined,
  options?: { autoJoin?: boolean }
): string;
export function matchSharePath(matchId: string | null | undefined, code: string | null | undefined): string;
export function matchShareUrl(
  origin: string | null | undefined,
  matchId: string | null | undefined,
  code: string | null | undefined
): string;
export function resolveReferralOrigin(
  configuredOrigin: string | null | undefined,
  currentOrigin: string | null | undefined
): string;