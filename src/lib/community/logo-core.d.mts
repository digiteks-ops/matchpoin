export const COMMUNITY_LOGO_BUCKET: string;
export const COMMUNITY_LOGO_MAX_BYTES: number;
export const COMMUNITY_LOGO_MAX_DIMENSION: number;

export function normalizeLogoExtension(value: string | null | undefined): string;
export function communityLogoStoragePath(
  communityId: string,
  extension: string,
  randomId: string
): string;
export function isCommunityLogoObjectKey(
  key: string | null | undefined,
  communityId: string
): boolean;
export function communityLogoUrl(
  baseUrl: string | null | undefined,
  key: string | null | undefined,
  version?: string | null
): string | null;
export function normalizeSupabaseBaseUrl(
  value: string | null | undefined
): string | null;
export function isCommunityId(value: string | null | undefined): boolean;