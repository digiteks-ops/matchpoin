export const PHOTO_PROOF_MAX_BYTES: number;
export const PHOTO_PROOF_ALLOWED_TYPES: string[];
export const PHOTO_PROOF_REQUIRED_MESSAGE: string;
export const PHOTO_PROOF_INSTRUCTIONS: string;

export function detectImageType(bytes: Uint8Array | null | undefined): string | null;
export function stripJpegMetadata(bytes: Uint8Array | null | undefined): Uint8Array | null;
export function stripPngMetadata(bytes: Uint8Array | null | undefined): Uint8Array | null;
export function stripWebpMetadata(bytes: Uint8Array | null | undefined): Uint8Array | null;
export function stripImageMetadata(
  bytes: Uint8Array | null | undefined,
  type?: string | null
): Uint8Array | null;

export interface PhotoProofValidation {
  ok: boolean;
  error: string | null;
  type: string | null;
  bytes: Uint8Array | null;
  size: number;
}
export function validatePhotoProof(
  input: Uint8Array | ArrayBuffer | null | undefined,
  options?: { maxBytes?: number }
): PhotoProofValidation;

export function extensionForImageType(type: string | null | undefined): string | null;
