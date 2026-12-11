import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";
import {
  DEFAULT_STORAGE_LIMIT_BYTES,
  computeStoragePercent,
  storageUsageLevel,
} from "./usage-core";
import type { StorageBucketUsage, StorageUsage } from "./usage-types";

interface StorageUsageRow {
  bucket_id: string;
  object_count: number | string | null;
  total_bytes: number | string | null;
}

function resolveLimitBytes(): number {
  const raw = process.env.SUPABASE_STORAGE_LIMIT_BYTES?.trim();
  if (!raw) return DEFAULT_STORAGE_LIMIT_BYTES;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_STORAGE_LIMIT_BYTES;
}

function toNumber(value: number | string | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Aggregated file-storage usage for the super admin capacity warning.
 *
 * Reads `storage.objects` through the `public.storage_usage()` RPC because the
 * `storage` schema is not exposed by PostgREST. Returns null when the service
 * role or the RPC is unavailable so the dashboard can keep rendering.
 */
export async function getStorageUsage(): Promise<StorageUsage | null> {
  const admin = createAdminClient();
  if (!admin) return null;

  const { data, error } = await admin.rpc("storage_usage");
  if (error) {
    logError("storage.usage", error);
    return null;
  }

  const buckets: StorageBucketUsage[] = ((data ?? []) as StorageUsageRow[])
    .map((row) => ({
      bucketId: row.bucket_id,
      objectCount: toNumber(row.object_count),
      totalBytes: toNumber(row.total_bytes),
    }))
    .sort((a, b) => b.totalBytes - a.totalBytes);

  const totalBytes = buckets.reduce((sum, bucket) => sum + bucket.totalBytes, 0);
  const totalObjects = buckets.reduce(
    (sum, bucket) => sum + bucket.objectCount,
    0
  );
  const limitBytes = resolveLimitBytes();
  const percent = computeStoragePercent(totalBytes, limitBytes);

  return {
    totalBytes,
    totalObjects,
    limitBytes,
    percent,
    level: storageUsageLevel(percent),
    buckets,
  };
}