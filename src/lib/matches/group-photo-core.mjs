// Foto bersama pertandingan (group photo) — OPSIONAL, satu foto per match.
//
// Berbeda dari foto bukti (wajib, privat, di `match-proofs`), foto bersama
// memang untuk dilihat peserta dan pengunjung halaman pertandingan, jadi
// disimpan di bucket publik `match-results`.
//
// Referensi foto disimpan di `matches.metadata.group_photo` supaya tidak perlu
// kolom/tabel baru: satu object key per pertandingan, diganti bila host
// mengunggah foto baru.
//
// Modul ini murni (tanpa React/database) agar aturannya bisa diuji lewat
// `node --test`.

import { validatePhotoProof } from "./photo-proof-core.mjs";

/** Batas berkas foto bersama. Bucket `match-results` sendiri mengizinkan 10 MB. */
export const GROUP_PHOTO_MAX_BYTES = 5 * 1024 * 1024;

/** Kunci metadata tempat referensi foto bersama disimpan. */
export const GROUP_PHOTO_METADATA_KEY = "group_photo";

export const GROUP_PHOTO_LABEL = "Foto Bersama";
export const GROUP_PHOTO_HELP =
  "Opsional. Satu foto bersama seluruh pemain untuk dikenang dan dibagikan di halaman pertandingan.";
export const GROUP_PHOTO_EMPTY_TEXT =
  "Belum ada foto bersama. Host atau peserta dapat menambahkan satu foto.";

function asRecord(value) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

/**
 * Membaca referensi foto bersama dari metadata pertandingan.
 * Mengembalikan `null` bila tidak ada atau bentuknya tidak sah.
 *
 * @param {unknown} metadata
 * @returns {{ path: string, uploadedBy: string | null, uploadedAt: string | null } | null}
 */
export function readGroupPhoto(metadata) {
  const raw = asRecord(asRecord(metadata)[GROUP_PHOTO_METADATA_KEY]);
  const path = typeof raw.path === "string" ? raw.path.trim() : "";
  if (!path || path.includes("..") || !path.startsWith("matches/")) return null;
  return {
    path,
    uploadedBy: typeof raw.uploaded_by === "string" && raw.uploaded_by ? raw.uploaded_by : null,
    uploadedAt:
      typeof raw.uploaded_at === "string" && raw.uploaded_at ? raw.uploaded_at : null,
  };
}

/**
 * Metadata baru dengan referensi foto bersama ditambahkan/diganti.
 * Metadata lain tidak disentuh.
 *
 * @param {unknown} metadata
 * @param {{ path: string, uploadedBy?: string | null, uploadedAt?: string }} entry
 * @returns {Record<string, unknown>}
 */
export function withGroupPhoto(metadata, entry) {
  const path = typeof entry?.path === "string" ? entry.path.trim() : "";
  if (!path) return { ...asRecord(metadata) };
  return {
    ...asRecord(metadata),
    [GROUP_PHOTO_METADATA_KEY]: {
      path,
      uploaded_by: entry?.uploadedBy ?? null,
      uploaded_at: entry?.uploadedAt ?? new Date().toISOString(),
    },
  };
}

/**
 * Metadata baru tanpa referensi foto bersama. Kunci lain dipertahankan.
 *
 * @param {unknown} metadata
 * @returns {Record<string, unknown>}
 */
export function withoutGroupPhoto(metadata) {
  const next = { ...asRecord(metadata) };
  delete next[GROUP_PHOTO_METADATA_KEY];
  return next;
}

/**
 * Validasi berkas foto bersama: format dikenali dari isi berkas, metadata
 * EXIF/GPS dibuang, ukuran dibatasi `GROUP_PHOTO_MAX_BYTES`.
 *
 * @param {Uint8Array | ArrayBuffer | null | undefined} input
 * @returns {import("./photo-proof-core.mjs").PhotoProofValidation}
 */
export function validateGroupPhoto(input) {
  return validatePhotoProof(input, { maxBytes: GROUP_PHOTO_MAX_BYTES });
}