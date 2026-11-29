// Pure helpers for community logo paths and URLs. They are shared by server
// routes, server components and client components, so this module must stay
// free of Node.js or browser-only APIs.

export const COMMUNITY_LOGO_BUCKET = "community-logos";
export const COMMUNITY_LOGO_MAX_BYTES = 2 * 1024 * 1024;
export const COMMUNITY_LOGO_MAX_DIMENSION = 512;

const ALLOWED_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeLogoExtension(value) {
  const extension = String(value ?? "").toLowerCase();
  return ALLOWED_EXTENSIONS.has(extension) ? extension : "webp";
}

export function communityLogoStoragePath(communityId, extension, randomId) {
  const safeExtension = normalizeLogoExtension(extension);
  const safeId = String(randomId ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  return `communities/${communityId}/${safeId}.${safeExtension}`;
}

export function isCommunityLogoObjectKey(key, communityId) {
  if (typeof key !== "string" || typeof communityId !== "string") return false;
  if (key.includes("..")) return false;
  const prefix = `communities/${communityId}/`;
  if (!key.startsWith(prefix)) return false;
  const filename = key.slice(prefix.length);
  return /^[a-zA-Z0-9._-]+$/.test(filename) && filename.length > 0;
}

export function communityLogoUrl(baseUrl, key, version) {
  if (!baseUrl || !key) return null;
  if (typeof key !== "string") return null;
  if (!key.startsWith("communities/") || key.includes("..")) return null;

  const base = baseUrl.trim().replace(/\/+$/, "");
  if (!base) return null;

  const cacheVersion =
    typeof version === "string" && version.trim()
      ? encodeURIComponent(version.trim())
      : "1";

  return `${base}/storage/v1/object/public/${COMMUNITY_LOGO_BUCKET}/${key}?v=${cacheVersion}`;
}

export function isCommunityId(value) {
  return typeof value === "string" && UUID_PATTERN.test(value);
}