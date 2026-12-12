export type StorageUsageLevel = "ok" | "warning" | "critical";

export interface StorageBucketUsage {
  bucketId: string;
  objectCount: number;
  totalBytes: number;
}

export interface StorageUsage {
  totalBytes: number;
  totalObjects: number;
  limitBytes: number;
  percent: number;
  level: StorageUsageLevel;
  buckets: StorageBucketUsage[];
}