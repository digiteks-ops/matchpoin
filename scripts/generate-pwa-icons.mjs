#!/usr/bin/env node
/**
 * Menghasilkan ikon PWA MATCHPOIN tanpa dependensi gambar.
 *
 * Ikon dibuat dari lambang yang sama dengan `src/components/layout/logo.tsx`
 * (huruf "M" putih + bola tenis lime di atas kotak navy) lalu di-encode sebagai
 * PNG dengan `zlib` bawaan Node. Jalankan ulang bila lambang berubah:
 *
 *   node scripts/generate-pwa-icons.mjs
 *
 * Berkas hasilnya di-commit ke `public/icons/` supaya build produksi tidak
 * perlu menjalankan skrip ini.
 */
import { deflateSync } from "node:zlib";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "public", "icons");

const NAVY = [0x0b, 0x1f, 0x44];
const WHITE = [0xff, 0xff, 0xff];
const LIME = [0xa6, 0xff, 0x00];

/** Ruang koordinat lambang, sama dengan viewBox SVG di komponen Logo. */
const VIEWBOX = 40;

const M_POINTS = [
  [9, 29],
  [9, 13],
  [16.5, 24],
  [20, 18.5],
  [23.5, 24],
  [31, 13],
  [31, 29],
];
const M_STROKE = 3.2;

const ACCENT_POINTS = cubicPoints([7, 32], [15, 35], [25, 35], [33, 32], 16);
const ACCENT_STROKE = 2;

const BALL_CENTER = [20, 12];
const BALL_RADIUS = 5;
/** Dua jahitan bola tenis: busur membuka ke dalam seperti "(" dan ")". */
const BALL_SEAMS = [
  { center: [21.2, 12], radius: 2.95, from: 145, to: 215 },
  { center: [18.8, 12], radius: 2.95, from: -35, to: 35 },
];
const SEAM_STROKE = 0.55;

function cubicPoints(p0, p1, p2, p3, steps) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0];
    const y = u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1];
    points.push([x, y]);
  }
  return points;
}

function distanceToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function distanceToPolyline(px, py, points) {
  let best = Infinity;
  for (let i = 0; i < points.length - 1; i += 1) {
    const distance = distanceToSegment(px, py, points[i], points[i + 1]);
    if (distance < best) best = distance;
  }
  return best;
}

/**
 * Jarak titik ke busur jahitan bola. Busur hanya berlaku di antara `from` dan
 * `to` derajat; di luar rentang itu titik dianggap jauh.
 */
function distanceToArc(px, py, { center, radius, from, to }) {
  const dx = px - center[0];
  const dy = py - center[1];
  let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const start = normalizeAngle(from);
  const sweep = normalizeAngle(to - from);
  const delta = normalizeAngle(angle - start);
  if (delta > sweep) return Infinity;
  return Math.abs(Math.hypot(dx, dy) - radius);
}

function normalizeAngle(degrees) {
  const value = degrees % 360;
  return value < 0 ? value + 360 : value;
}

/**
 * Warna satu titik di ruang koordinat lambang.
 * `inset` mengecilkan lambang agar aman dari pemotongan ikon maskable.
 */
function sampleColor(x, y, scale, offset) {
  // Ubah koordinat kanvas menjadi koordinat lambang (0–40).
  const vx = (x - offset) / scale;
  const vy = (y - offset) / scale;
  if (vx < 0 || vy < 0 || vx > VIEWBOX || vy > VIEWBOX) return NAVY;

  const toBall = Math.hypot(vx - BALL_CENTER[0], vy - BALL_CENTER[1]);
  if (toBall <= BALL_RADIUS) {
    for (const seam of BALL_SEAMS) {
      if (distanceToArc(vx, vy, seam) <= SEAM_STROKE) return NAVY;
    }
    return LIME;
  }
  if (distanceToPolyline(vx, vy, M_POINTS) <= M_STROKE / 2) return WHITE;
  if (distanceToPolyline(vx, vy, ACCENT_POINTS) <= ACCENT_STROKE / 2) return LIME;
  return NAVY;
}

function renderIcon(size, { emblemRatio = 0.7, samples = 3 } = {}) {
  const scale = (size * emblemRatio) / VIEWBOX;
  const offset = (size - VIEWBOX * scale) / 2;
  const pixels = Buffer.alloc(size * size * 4);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const color = sampleColor(
            x + (sx + 0.5) / samples,
            y + (sy + 0.5) / samples,
            scale,
            offset
          );
          r += color[0];
          g += color[1];
          b += color[2];
        }
      }
      const total = samples * samples;
      const index = (y * size + x) * 4;
      pixels[index] = Math.round(r / total);
      pixels[index + 1] = Math.round(g / total);
      pixels[index + 2] = Math.round(b / total);
      pixels[index + 3] = 255;
    }
  }
  return encodePng(size, size, pixels);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  // Setiap baris diawali satu byte filter (0 = None).
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

const TARGETS = [
  // Ikon biasa: lambang besar. Latar penuh (bukan transparan) supaya iOS dan
  // Android bisa membulatkan sudutnya sendiri.
  { file: "icon-192.png", size: 192, emblemRatio: 0.74 },
  { file: "icon-512.png", size: 512, emblemRatio: 0.74 },
  // Maskable: lambang lebih kecil agar tidak terpotong bentuk lingkaran/squircle.
  { file: "maskable-512.png", size: 512, emblemRatio: 0.52 },
  // iOS membaca apple-touch-icon 180x180 dari <link rel="apple-touch-icon">.
  { file: "apple-touch-icon.png", size: 180, emblemRatio: 0.74 },
];

await mkdir(OUT_DIR, { recursive: true });
for (const target of TARGETS) {
  const png = renderIcon(target.size, { emblemRatio: target.emblemRatio });
  await writeFile(join(OUT_DIR, target.file), png);
  console.log(`${target.file} — ${png.length.toLocaleString("id-ID")} byte`);
}