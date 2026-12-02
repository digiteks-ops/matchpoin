export const GROUP_PHOTO_MAX_BYTES: number;
export const GROUP_PHOTO_METADATA_KEY: string;
export const GROUP_PHOTO_LABEL: string;
export const GROUP_PHOTO_HELP: string;
export const GROUP_PHOTO_EMPTY_TEXT: string;

export interface GroupPhotoRef {
  path: string;
  uploadedBy: string | null;
  uploadedAt: string | null;
}

export function readGroupPhoto(metadata: unknown): GroupPhotoRef | null;
export function withGroupPhoto(
  metadata: unknown,
  entry: { path: string; uploadedBy?: string | null; uploadedAt?: string }
): Record<string, unknown>;
export function withoutGroupPhoto(metadata: unknown): Record<string, unknown>;
export interface GroupPhotoValidation {
  ok: boolean;
  error: string | null;
  type: string | null;
  bytes: Uint8Array | null;
  size: number;
}
export function validateGroupPhoto(
  input: Uint8Array | ArrayBuffer | null | undefined
): GroupPhotoValidation;