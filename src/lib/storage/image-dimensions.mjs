// Pure image-dimension parser used by server-side validation. It reads the
// standard headers of PNG/JPEG/WebP without a native imaging dependency.

/**
 * @param {Uint8Array} bytes
 * @returns {{ width: number, height: number } | null}
 */
export function readImageDimensions(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  return readPngDimensions(bytes) ?? readJpegDimensions(bytes) ?? readWebpDimensions(bytes);
}

function readPngDimensions(bytes) {
  const signature =
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;

  if (!signature) return null;

  const width = (bytes[16] << 24) | (bytes[17] << 16) | (bytes[18] << 8) | bytes[19];
  const height = (bytes[20] << 24) | (bytes[21] << 16) | (bytes[22] << 8) | bytes[23];

  return normalizeDimensions(width, height);
}

function readJpegDimensions(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;

  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }

    const marker = bytes[offset + 1];
    // Standalone markers that have no payload.
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }

    const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segmentLength < 2) return null;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);

    if (isSof && offset + 9 < bytes.length) {
      const height = (bytes[offset + 5] << 8) | bytes[offset + 6];
      const width = (bytes[offset + 7] << 8) | bytes[offset + 8];
      return normalizeDimensions(width, height);
    }

    offset += 2 + segmentLength;
  }

  return null;
}

function readWebpDimensions(bytes) {
  const riff =
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;

  if (!riff) return null;

  let offset = 12;
  while (offset + 12 <= bytes.length) {
    const chunkFourcc = String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
    const chunkSize = readLittleEndian24(bytes, offset + 4);
    const dataOffset = offset + 8;

    if (chunkFourcc === "VP8X" && dataOffset + 10 <= bytes.length) {
      const width = readLittleEndian24(bytes, dataOffset + 4) + 1;
      const height = readLittleEndian24(bytes, dataOffset + 7) + 1;
      return normalizeDimensions(width, height);
    }

    if (chunkFourcc === "VP8 " && dataOffset + 10 <= bytes.length) {
      const width = (bytes[dataOffset + 6] | (bytes[dataOffset + 7] << 8)) & 0x3fff;
      const height = (bytes[dataOffset + 8] | (bytes[dataOffset + 9] << 8)) & 0x3fff;
      return normalizeDimensions(width, height);
    }

    if (chunkFourcc === "VP8L" && dataOffset + 5 <= bytes.length) {
      const width = 1 + (((bytes[dataOffset + 2] & 0x3f) << 8) | bytes[dataOffset + 1]);
      const height =
        1 +
        (((bytes[dataOffset + 4] & 0x0f) << 10) |
          (bytes[dataOffset + 3] << 2) |
          ((bytes[dataOffset + 2] & 0xc0) >> 6));
      return normalizeDimensions(width, height);
    }

    offset = dataOffset + chunkSize + (chunkSize % 2);
  }

  return null;
}

function readLittleEndian24(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

function normalizeDimensions(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
  if (width <= 0 || height <= 0) return null;
  return { width, height };
}