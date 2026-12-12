import "server-only";
import { randomUUID } from "node:crypto";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import {
  COMMUNITY_LOGO_BUCKET,
  COMMUNITY_LOGO_MAX_BYTES,
  COMMUNITY_LOGO_MAX_DIMENSION,
} from "@/lib/community/logo-core.mjs";
import { readImageDimensions } from "./image-dimensions.mjs";
import { normalizeAvatarUrl } from "@/lib/profile/avatar-core.mjs";

const SIGNED_UPLOAD_TTL_SECONDS = 300;
const SIGNED_READ_TTL_SECONDS = 3600;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_DOCUMENT_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

let cachedAdminClient: ReturnType<typeof createSupabaseClient> | null = null;

export class InvalidSupabaseImageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSupabaseImageError";
  }
}

export class InvalidSupabaseDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidSupabaseDocumentError";
  }
}

export function isSupabaseStorageConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

function getAdminClient() {
  if (cachedAdminClient) return cachedAdminClient;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !key) {
    throw new Error(
      "Supabase Storage is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
    );
  }
  cachedAdminClient = createSupabaseClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return cachedAdminClient;
}

function bucketFor(kind: "avatar" | "evidence" | "tournament" | "community_logo"): string {
  if (kind === "avatar") return process.env.SUPABASE_STORAGE_AVATARS_BUCKET ?? "avatars";
  if (kind === "evidence") return process.env.SUPABASE_STORAGE_EVIDENCE_BUCKET ?? "match-evidence";
  if (kind === "community_logo") return COMMUNITY_LOGO_BUCKET;
  return process.env.SUPABASE_STORAGE_TOURNAMENT_BUCKET ?? "tournament-documents";
}

function extensionFor(contentType: string): string {
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  if (contentType === "application/pdf") return "pdf";
  throw new Error("Unsupported file type.");
}

export function isAllowedImageType(contentType: string): boolean {
  return ALLOWED_IMAGE_TYPES.has(contentType);
}

export function isAllowedDocumentType(contentType: string): boolean {
  return ALLOWED_DOCUMENT_TYPES.has(contentType);
}

function matchesImageSignature(contentType: string, bytes: Uint8Array): boolean {
  if (contentType === "image/jpeg") {
    return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (contentType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  return (
    contentType === "image/webp" &&
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function matchesPdfSignature(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

export function isOwnedEvidenceKey(key: string, matchId: string, userId: string): boolean {
  return key.startsWith(`matches/${matchId}/evidence/${userId}/`) && !key.includes("..");
}

export function isOwnedTournamentKey(key: string, tournamentId: string, userId: string): boolean {
  return key.startsWith(`tournaments/${tournamentId}/${userId}/`) && !key.includes("..");
}

export async function createImageUploadUrl(
  userId: string,
  contentType: string,
  size: number,
  scope: { kind: "avatar" } | { kind: "evidence"; matchId: string }
) {
  if (!isAllowedImageType(contentType)) throw new Error("Unsupported image type.");
  const maxBytes = scope.kind === "avatar" ? 5 * 1024 * 1024 : 1024 * 1024;
  if (!Number.isInteger(size) || size < 1 || size > maxBytes) {
    throw new Error(`File size exceeds limit of ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
  }
  const extension = extensionFor(contentType);
  const bucket = bucketFor(scope.kind);
  const key =
    scope.kind === "avatar"
      ? `avatars/${userId}/${randomUUID()}.${extension}`
      : `matches/${scope.matchId}/evidence/${userId}/${randomUUID()}.${extension}`;

  const client = getAdminClient();
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(key);
  if (error) throw new Error(`Failed to create signed upload URL: ${error.message}`);
  return {
    objectKey: key,
    uploadUrl: data.signedUrl,
    expiresIn: SIGNED_UPLOAD_TTL_SECONDS,
    headers: { "Content-Type": contentType },
  };
}

export async function createDocumentUploadUrl(
  userId: string,
  contentType: string,
  size: number,
  tournamentId: string
) {
  if (!isAllowedDocumentType(contentType)) throw new Error("Unsupported document type.");
  const maxBytes = 10 * 1024 * 1024; // 10 MB for documents
  if (!Number.isInteger(size) || size < 1 || size > maxBytes) {
    throw new Error(`File size exceeds limit of ${Math.floor(maxBytes / 1024 / 1024)} MB.`);
  }
  const extension = extensionFor(contentType);
  const bucket = bucketFor("tournament");
  const key = `tournaments/${tournamentId}/${userId}/${randomUUID()}.${extension}`;

  const client = getAdminClient();
  const { data, error } = await client.storage.from(bucket).createSignedUploadUrl(key);
  if (error) throw new Error(`Failed to create signed upload URL: ${error.message}`);
  return {
    objectKey: key,
    uploadUrl: data.signedUrl,
    expiresIn: SIGNED_UPLOAD_TTL_SECONDS,
    headers: { "Content-Type": contentType },
  };
}

/**
 * Bucket privat untuk foto bukti hasil pertandingan.
 * Tidak dapat dibaca publik: hanya peserta pertandingan dan admin, dan aplikasi
 * selalu menyajikan tautan bertanda tangan (signed URL).
 */
export const MATCH_PROOF_BUCKET =
  process.env.SUPABASE_STORAGE_PROOF_BUCKET ?? "match-proofs";

const MATCH_PROOF_READ_TTL_SECONDS = 3600;

export function isMatchProofKey(key: string, matchId: string, userId: string): boolean {
  return key.startsWith(`matches/${matchId}/proof/${userId}/`) && !key.includes("..");
}

/** Menyimpan foto bukti yang sudah divalidasi & dibersihkan metadatanya. */
export async function uploadMatchProofObject(input: {
  matchId: string;
  userId: string;
  bytes: Uint8Array;
  contentType: string;
  extension: string;
}): Promise<string> {
  const key = `matches/${input.matchId}/proof/${input.userId}/${randomUUID()}.${input.extension}`;
  const client = getAdminClient();
  const { error } = await client.storage.from(MATCH_PROOF_BUCKET).upload(key, Buffer.from(input.bytes), {
    contentType: input.contentType,
    upsert: false,
    cacheControl: "3600",
  });
  if (error) throw new Error(`Gagal menyimpan foto bukti: ${error.message}`);
  return key;
}

/** Memastikan foto bukti benar-benar ada di bucket privat sebelum hasil diterima. */
export async function matchProofObjectExists(key: string): Promise<boolean> {
  if (!key || key.includes("..") || !key.startsWith("matches/")) return false;
  const client = getAdminClient();
  const { data, error } = await client.storage.from(MATCH_PROOF_BUCKET).exists(key);
  if (error) {
    throw new Error(`Gagal memverifikasi foto bukti: ${error.message}`);
  }
  return Boolean(data);
}

export async function signMatchProofUrl(key: string): Promise<string> {
  if (!key || key.includes("..") || !key.startsWith("matches/")) {
    throw new Error("Invalid match proof key.");
  }
  const client = getAdminClient();
  const { data, error } = await client.storage
    .from(MATCH_PROOF_BUCKET)
    .createSignedUrl(key, MATCH_PROOF_READ_TTL_SECONDS);
  if (error) throw new Error(`Gagal membuat tautan foto bukti: ${error.message}`);
  return data.signedUrl;
}

export async function signMatchProofUrls(keys: string[]): Promise<string[]> {
  return Promise.all(keys.map((key) => signMatchProofUrl(key)));
}

export async function removeMatchProofObject(key: string): Promise<void> {
  if (!key || !key.startsWith("matches/") || key.includes("..")) return;
  const client = getAdminClient();
  const { error } = await client.storage.from(MATCH_PROOF_BUCKET).remove([key]);
  if (error) {
    console.warn("Gagal menghapus foto bukti:", error.message);
  }
}

/**
 * Bucket publik untuk foto bersama pertandingan.
 *
 * Berbeda dari `match-proofs` (bukti skor, privat), foto bersama memang untuk
 * dilihat peserta dan pengunjung halaman pertandingan, jadi boleh dibaca publik
 * dan cukup disimpan sebagai URL tetap tanpa signed URL.
 */
export const MATCH_RESULT_BUCKET =
  process.env.SUPABASE_STORAGE_MATCH_RESULTS_BUCKET ?? "match-results";

/** Object key foto bersama: matches/{matchId}/{userId}/{uuid}.{ext} */
export async function uploadMatchGroupPhoto(input: {
  matchId: string;
  userId: string;
  bytes: Uint8Array;
  contentType: string;
  extension: string;
}): Promise<string> {
  const key = `matches/${input.matchId}/${input.userId}/${randomUUID()}.${input.extension}`;
  const client = getAdminClient();
  const { error } = await client.storage
    .from(MATCH_RESULT_BUCKET)
    .upload(key, Buffer.from(input.bytes), {
      contentType: input.contentType,
      upsert: false,
      cacheControl: "3600",
    });
  if (error) throw new Error(`Gagal menyimpan foto bersama: ${error.message}`);
  return key;
}

/** URL publik untuk object key di bucket `match-results`. */
export function publicMatchGroupPhotoUrl(key: string): string {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  if (!base || !key) return "";
  return `${base}/storage/v1/object/public/${MATCH_RESULT_BUCKET}/${key}`;
}

export async function removeMatchGroupPhotoObject(key: string): Promise<void> {
  if (!key || !key.startsWith("matches/") || key.includes("..")) return;
  const client = getAdminClient();
  const { error } = await client.storage.from(MATCH_RESULT_BUCKET).remove([key]);
  if (error) {
    console.warn("Gagal menghapus foto bersama:", error.message);
  }
}

export async function signAssetReadUrl(key: string): Promise<string> {
  if (!key || key.startsWith("/") || key.includes("..")) {
    throw new Error("Invalid object key.");
  }
  const client = getAdminClient();
  let bucket: string;
  if (key.startsWith("avatars/")) bucket = bucketFor("avatar");
  else if (key.startsWith("matches/")) bucket = bucketFor("evidence");
  else if (key.startsWith("tournaments/")) bucket = bucketFor("tournament");
  else if (key.startsWith("communities/")) bucket = bucketFor("community_logo");
  else throw new Error("Unknown key prefix.");
  const { data, error } = await client.storage.from(bucket).createSignedUrl(key, SIGNED_READ_TTL_SECONDS);
  if (error) throw new Error(`Failed to create signed read URL: ${error.message}`);
  return data.signedUrl;
}

export async function signAssetReadUrls(keys: string[]): Promise<string[]> {
  return Promise.all(keys.map((key) => signAssetReadUrl(key)));
}

function bucketForAssetKey(key: string): string | null {
  if (key.startsWith("avatars/")) return bucketFor("avatar");
  if (key.startsWith("matches/")) return bucketFor("evidence");
  if (key.startsWith("tournaments/")) return bucketFor("tournament");
  if (key.startsWith("communities/")) return bucketFor("community_logo");
  return null;
}

/**
 * Menandatangani banyak avatar sekaligus.
 *
 * Sebelumnya setiap avatar memanggil `createSignedUrl` sendiri-sendiri (N+1 ke
 * Storage API untuk satu halaman daftar pemain). Di sini kunci dikelompokkan
 * per bucket lalu ditandatangani dalam satu panggilan `createSignedUrls`.
 * URL publik (`https://…`) dilewatkan apa adanya tanpa panggilan jaringan.
 */
export async function signAvatarUrls(
  keys: Array<string | null | undefined>
): Promise<Array<string | null>> {
  const results: Array<string | null> = keys.map((key) => {
    if (!key) return null;
    if (/^https?:\/\//i.test(key)) return normalizeAvatarUrl(key);
    return null;
  });

  const pendingByBucket = new Map<string, { indexes: number[]; paths: string[] }>();
  keys.forEach((key, index) => {
    if (!key || results[index] !== null) return;
    if (key.includes("..")) return;
    const bucket = bucketForAssetKey(key);
    if (!bucket) return;
    const entry = pendingByBucket.get(bucket) ?? { indexes: [], paths: [] };
    entry.indexes.push(index);
    entry.paths.push(key);
    pendingByBucket.set(bucket, entry);
  });

  if (pendingByBucket.size === 0) return results;

  // Tanpa kredensial Storage tidak ada yang bisa ditandatangani; avatar
  // sekadar tidak tampil, halaman tetap terbuka.
  if (!isSupabaseStorageConfigured()) return results;

  const client = getAdminClient();
  await Promise.all(
    Array.from(pendingByBucket.values()).map(async ({ indexes, paths }) => {
      const bucket = bucketForAssetKey(paths[0]);
      if (!bucket) return;
      const { data, error } = await client.storage
        .from(bucket)
        .createSignedUrls(paths, SIGNED_READ_TTL_SECONDS);
      if (error || !data) return;
      const byPath = new Map(data.map((item) => [item.path, item.signedUrl]));
      indexes.forEach((targetIndex, position) => {
        const signed = byPath.get(paths[position]);
        if (signed) results[targetIndex] = signed;
      });
    })
  );

  return results;
}

export async function signAvatarUrl(key: string | null): Promise<string | null> {
  if (!key) return null;
  if (/^https?:\/\//i.test(key)) return normalizeAvatarUrl(key);
  if (!key.startsWith("avatars/") || key.includes("..")) return null;
  return signAssetReadUrl(key);
}

export async function inspectImageObject(key: string) {
  const client = getAdminClient();
  const bucket = key.startsWith("avatars/") ? bucketFor("avatar") : bucketFor("evidence");
  const { data, error } = await client.storage.from(bucket).download(key);
  if (error) throw new InvalidSupabaseImageError(`Failed to download object: ${error.message}`);
  const arrayBuffer = await data.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const contentType = data.type || "";
  const size = bytes.length;
  if (!isAllowedImageType(contentType) || size < 1 || size > 5 * 1024 * 1024) {
    throw new InvalidSupabaseImageError("Invalid image object or size exceeds limit.");
  }
  if (!matchesImageSignature(contentType, bytes.slice(0, 12))) {
    throw new InvalidSupabaseImageError("File content does not match declared image format.");
  }
  return { contentType, size };
}

export async function inspectCommunityLogoObject(key: string) {
  const client = getAdminClient();
  const bucket = bucketFor("community_logo");
  const { data, error } = await client.storage.from(bucket).download(key);
  if (error) throw new InvalidSupabaseImageError(`Failed to download community logo: ${error.message}`);

  const arrayBuffer = await data.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const contentType = data.type || "";
  const size = bytes.length;

  if (!isAllowedImageType(contentType) || size < 1 || size > COMMUNITY_LOGO_MAX_BYTES) {
    throw new InvalidSupabaseImageError("Invalid community logo type or size exceeds limit.");
  }
  if (!matchesImageSignature(contentType, bytes.slice(0, 12))) {
    throw new InvalidSupabaseImageError("File content does not match declared image format.");
  }

  const dimensions = readImageDimensions(bytes);
  if (
    !dimensions ||
    dimensions.width > COMMUNITY_LOGO_MAX_DIMENSION ||
    dimensions.height > COMMUNITY_LOGO_MAX_DIMENSION
  ) {
    throw new InvalidSupabaseImageError(
      `Community logo must be at most ${COMMUNITY_LOGO_MAX_DIMENSION}x${COMMUNITY_LOGO_MAX_DIMENSION} pixels.`
    );
  }

  return { contentType, size, width: dimensions.width, height: dimensions.height };
}

export async function removeCommunityLogoObject(key: string): Promise<void> {
  if (!key || !key.startsWith("communities/") || key.includes("..")) return;
  const client = getAdminClient();
  const { error } = await client.storage.from(bucketFor("community_logo")).remove([key]);
  if (error) {
    console.warn("Failed to remove community logo object:", error.message);
  }
}

export async function inspectDocumentObject(key: string) {
  const client = getAdminClient();
  const bucket = bucketFor("tournament");
  const { data, error } = await client.storage.from(bucket).download(key);
  if (error) throw new InvalidSupabaseDocumentError(`Failed to download object: ${error.message}`);
  const arrayBuffer = await data.arrayBuffer();
  const bytes = new Uint8Array(arrayBuffer);
  const contentType = data.type || "";
  const size = bytes.length;
  if (!isAllowedDocumentType(contentType) || size < 1 || size > 10 * 1024 * 1024) {
    throw new InvalidSupabaseDocumentError("Invalid document object or size exceeds limit.");
  }
  if (contentType === "application/pdf" && !matchesPdfSignature(bytes.slice(0, 5))) {
    throw new InvalidSupabaseDocumentError("File content does not match PDF format.");
  }
  if (isAllowedImageType(contentType) && !matchesImageSignature(contentType, bytes.slice(0, 12))) {
    throw new InvalidSupabaseDocumentError("File content does not match declared image format.");
  }
  return { contentType, size };
}