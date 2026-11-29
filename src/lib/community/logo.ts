import { communityLogoUrl } from "./logo-core.mjs";

export {
  COMMUNITY_LOGO_BUCKET,
  COMMUNITY_LOGO_MAX_BYTES,
  COMMUNITY_LOGO_MAX_DIMENSION,
  communityLogoStoragePath,
  isCommunityLogoObjectKey,
} from "./logo-core.mjs";

export interface CommunityLogoSource {
  logo_key?: string | null;
  logo_updated_at?: string | null;
}

/**
 * Resolves a stored logo key into a public Supabase Storage URL. The
 * `logo_updated_at` value is appended as a cache-busting version so a replaced
 * logo appears immediately across the app.
 */
export function resolveCommunityLogoUrl(
  source: CommunityLogoSource | null | undefined
): string | null {
  if (!source?.logo_key) return null;
  return communityLogoUrl(
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? null,
    source.logo_key,
    source.logo_updated_at ?? null
  );
}