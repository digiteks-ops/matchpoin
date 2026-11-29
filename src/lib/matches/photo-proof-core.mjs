/**
 * Validasi foto bukti hasil pertandingan (Phase 4 PART 2).
 *
 * Aturan bisnis:
 *   - Hanya JPEG / PNG / WebP, diverifikasi dari ISI BERKAS (magic bytes),
 *     bukan dari ekstensi atau MIME yang dikirim klien.
 *   - Maksimum 1 MB (batas keras, ditegakkan di server).
 *   - Metadata EXIF/GPS dibuang sebelum disimpan.
 *
 * Modul murni: tidak ada dependensi native, jadi bisa dipakai di route handler
 * Node dan diuji dengan `node --test`.
 */

export const PHOTO_PROOF_MAX_BYTES = 1024 * 1024; // 1 MB
export const PHOTO_PROOF_ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];

export const PHOTO_PROOF_REQUIRED_MESSAGE =
  "Foto bukti pertandingan wajib diunggah sebelum hasil dikirim.";

export const PHOTO_PROOF_INSTRUCTIONS =
  "Foto berdua. Pemenang: kepala raket ke atas. Yang kalah: kepala raket ke bawah.";

function startsWith(bytes, signature, offset = 0) {
  if (bytes.length < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (bytes[offset + i] !== signature[i]) return false;
  }
  return true;
}

/** Mengenali format gambar dari magic bytes. `null` bila bukan gambar yang didukung. */
export function detectImageType(bytes) {
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return "image/webp";
  }
  return null;
}

/**
 * Membuang seluruh segmen metadata JPEG (APP0–APP15 dan COM).
 * APP1 memuat EXIF/GPS, APP2 memuat ICC, APP13 memuat IPTC — semuanya dibuang.
 * Data pemindaian gambar (setelah SOS) disalin apa adanya.
 */
export function stripJpegMetadata(bytes) {
  if (!bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  const out = [0xff, 0xd8];
  let index = 2;

  while (index + 1 < bytes.length) {
    if (bytes[index] !== 0xff) return null;
    let marker = bytes[index + 1];
    while (marker === 0xff) {
      index += 1;
      marker = bytes[index + 1];
    }

    // Marker tanpa payload.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(0xff, marker);
      index += 2;
      continue;
    }
    if (marker === 0xd9) {
      out.push(0xff, marker);
      return Uint8Array.from(out);
    }

    if (index + 3 >= bytes.length) return null;
    const length = (bytes[index + 2] << 8) | bytes[index + 3];
    if (length < 2) return null;
    const segmentEnd = index + 2 + length;
    if (segmentEnd > bytes.length) return null;

    // Mulai data gambar: salin sisa berkas tanpa perubahan.
    if (marker === 0xda) {
      for (let i = index; i < bytes.length; i += 1) out.push(bytes[i]);
      return Uint8Array.from(out);
    }

    const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe;
    if (!isMetadata) {
      for (let i = index; i < segmentEnd; i += 1) out.push(bytes[i]);
    }
    index = segmentEnd;
  }

  return null;
}

const PNG_METADATA_CHUNKS = new Set(["eXIf", "tEXt", "iTXt", "zTXt"]);

/** Membuang chunk teks/EXIF dari PNG tanpa menyentuh data gambar. */
export function stripPngMetadata(bytes) {
  if (!startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return null;
  const out = [];
  for (let i = 0; i < 8; i += 1) out.push(bytes[i]);

  let index = 8;
  while (index + 12 <= bytes.length) {
    const length =
      (bytes[index] << 24) | (bytes[index + 1] << 16) | (bytes[index + 2] << 8) | bytes[index + 3];
    if (length < 0) return null;
    const chunkEnd = index + 12 + length;
    if (chunkEnd > bytes.length) return null;

    const type = String.fromCharCode(
      bytes[index + 4],
      bytes[index + 5],
      bytes[index + 6],
      bytes[index + 7]
    );
    if (!PNG_METADATA_CHUNKS.has(type)) {
      for (let i = index; i < chunkEnd; i += 1) out.push(bytes[i]);
    }
    index = chunkEnd;
    if (type === "IEND") break;
  }

  return Uint8Array.from(out);
}

/** Membuang chunk EXIF/XMP dari WebP dan membersihkan flag di VP8X. */
export function stripWebpMetadata(bytes) {
  if (!startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) || !startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return null;
  }
  const chunks = [];
  let index = 12;

  while (index + 8 <= bytes.length) {
    const fourcc = String.fromCharCode(
      bytes[index],
      bytes[index + 1],
      bytes[index + 2],
      bytes[index + 3]
    );
    const size =
      bytes[index + 4] |
      (bytes[index + 5] << 8) |
      (bytes[index + 6] << 16) |
      (bytes[index + 7] << 24);
    if (size < 0) return null;
    const dataStart = index + 8;
    const dataEnd = dataStart + size;
    if (dataEnd > bytes.length) return null;

    if (fourcc !== "EXIF" && fourcc !== "XMP ") {
      const data = bytes.slice(dataStart, dataEnd);
      if (fourcc === "VP8X" && data.length >= 1) {
        // bit 0x08 = EXIF, bit 0x04 = XMP: bersihkan karena chunk-nya dibuang.
        data[0] = data[0] & ~0x08 & ~0x04;
      }
      chunks.push({ fourcc, data });
    }

    index = dataEnd + (size % 2); // padding ke batas genap
  }

  let total = 4; // "WEBP"
  for (const chunk of chunks) total += 8 + chunk.data.length + (chunk.data.length % 2);

  const out = new Uint8Array(8 + total);
  const view = new DataView(out.buffer);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  view.setUint32(4, total, true);
  out.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP

  let offset = 12;
  for (const chunk of chunks) {
    out.set(
      [
        chunk.fourcc.charCodeAt(0),
        chunk.fourcc.charCodeAt(1),
        chunk.fourcc.charCodeAt(2),
        chunk.fourcc.charCodeAt(3),
      ],
      offset
    );
    view.setUint32(offset + 4, chunk.data.length, true);
    out.set(chunk.data, offset + 8);
    offset += 8 + chunk.data.length + (chunk.data.length % 2);
  }

  return out;
}

/** Membuang metadata sesuai format terdeteksi. */
export function stripImageMetadata(bytes, type = detectImageType(bytes)) {
  if (!bytes || !type) return null;
  if (type === "image/jpeg") return stripJpegMetadata(bytes);
  if (type === "image/png") return stripPngMetadata(bytes);
  if (type === "image/webp") return stripWebpMetadata(bytes);
  return null;
}

/**
 * Validasi lengkap satu berkas foto bukti.
 *
 * @returns {{ ok: boolean, error: string | null, type: string | null, bytes: Uint8Array | null, size: number }}
 */
export function validatePhotoProof(input, options = {}) {
  const maxBytes = options.maxBytes ?? PHOTO_PROOF_MAX_BYTES;
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input ?? []);

  if (bytes.length === 0) {
    return { ok: false, error: "Berkas foto kosong.", type: null, bytes: null, size: 0 };
  }
  if (bytes.length > maxBytes) {
    return {
      ok: false,
      error: `Ukuran foto maksimal ${Math.round(maxBytes / 1024 / 1024)} MB. Kompres foto lalu coba lagi.`,
      type: null,
      bytes: null,
      size: bytes.length,
    };
  }

  const type = detectImageType(bytes);
  if (!type) {
    return {
      ok: false,
      error: "Format foto harus JPG, PNG, atau WEBP (berkas yang diunggah bukan gambar yang didukung).",
      type: null,
      bytes: null,
      size: bytes.length,
    };
  }

  const stripped = stripImageMetadata(bytes, type);
  if (!stripped || stripped.length === 0) {
    return {
      ok: false,
      error: "Foto tidak dapat diproses. Coba unggah ulang dari galeri.",
      type,
      bytes: null,
      size: bytes.length,
    };
  }
  if (stripped.length > maxBytes) {
    return {
      ok: false,
      error: `Ukuran foto maksimal ${Math.round(maxBytes / 1024 / 1024)} MB. Kompres foto lalu coba lagi.`,
      type,
      bytes: null,
      size: stripped.length,
    };
  }

  return { ok: true, error: null, type, bytes: stripped, size: stripped.length };
}

export function extensionForImageType(type) {
  if (type === "image/jpeg") return "jpg";
  if (type === "image/png") return "png";
  if (type === "image/webp") return "webp";
  return null;
}
