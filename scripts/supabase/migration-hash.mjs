// Hash isi file migrasi untuk `public.schema_migrations`.
//
// Baris pelacakan di produksi di-backfill pada 2026-12-08 dari checkout Windows,
// sehingga `content_hash`-nya kadang SHA-256 isi CRLF, kadang LF, dan untuk satu
// file campuran (semua baris LF kecuali baris terakhir CRLF). Line ending tidak
// mengubah arti SQL, jadi saat membandingkan ketiga bentuk diterima. Perubahan
// isi sungguhan tetap terdeteksi karena tidak cocok dengan satu pun bentuk.
//
// Bentuk kanonis (yang seharusnya disimpan) selalu LF, sesuai `.gitattributes`
// `* text=auto` — itu yang dipakai untuk baris baru dan untuk `--backfill`.
import { createHash } from "node:crypto";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");

/** Hash kanonis: isi dinormalisasi ke LF. Stabil di Windows maupun Linux. */
export function canonicalHash(content) {
  return sha256(content.replace(/\r\n/g, "\n"));
}

/**
 * Semua hash yang dianggap setara untuk sebuah file.
 * Hanya perbedaan line ending yang ditoleransi.
 */
export function acceptedHashes(content) {
  const lf = content.replace(/\r\n/g, "\n");
  return new Set([
    sha256(lf), // LF murni
    sha256(lf.replace(/\n/g, "\r\n")), // CRLF murni
    sha256(lf.replace(/\n$/, "\r\n")), // artefak checkout lama: LF + baris akhir CRLF
  ]);
}
