import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Best-effort cleanup of storage objects owned by a deleted user.
 *
 * Storage paths are not FK-linked to users, so we walk each bucket and delete
 * objects whose path contains the user id or one of their (already deleted)
 * match ids. Buckets are small; the walk is capped in depth and width.
 */
const BUCKETS = ["avatars", "match-proofs", "match-results", "community-logos"];
const MAX_DEPTH = 3;

interface Hit {
  bucket: string;
  path: string;
}

async function collectObjects(
  admin: SupabaseClient,
  bucket: string,
  prefix: string,
  needles: string[],
  hits: Hit[],
  depth: number
): Promise<void> {
  if (depth > MAX_DEPTH) return;
  const { data, error } = await admin.storage.from(bucket).list(prefix, { limit: 1000 });
  if (error || !Array.isArray(data)) return;

  for (const entry of data) {
    const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
    const isFolder = entry.id === null;
    if (isFolder) {
      await collectObjects(admin, bucket, fullPath, needles, hits, depth + 1);
      continue;
    }
    if (needles.some((needle) => fullPath.includes(needle))) {
      hits.push({ bucket, path: fullPath });
    }
  }
}

export interface StorageCleanupResult {
  deleted: number;
  failed: number;
}

export async function deleteUserStorageAssets(
  admin: SupabaseClient,
  userId: string,
  matchIds: string[]
): Promise<StorageCleanupResult> {
  const needles = [userId, ...matchIds].filter(Boolean);
  if (needles.length === 0) return { deleted: 0, failed: 0 };

  const hits: Hit[] = [];
  for (const bucket of BUCKETS) {
    await collectObjects(admin, bucket, "", needles, hits, 0);
  }
  if (hits.length === 0) return { deleted: 0, failed: 0 };

  let deleted = 0;
  let failed = 0;
  const byBucket = new Map<string, string[]>();
  for (const hit of hits) {
    const list = byBucket.get(hit.bucket) ?? [];
    list.push(hit.path);
    byBucket.set(hit.bucket, list);
  }

  for (const [bucket, paths] of Array.from(byBucket.entries())) {
    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { data, error } = await admin.storage.from(bucket).remove(chunk);
      if (error) {
        failed += chunk.length;
      } else {
        deleted += data?.length ?? chunk.length;
      }
    }
  }

  return { deleted, failed };
}