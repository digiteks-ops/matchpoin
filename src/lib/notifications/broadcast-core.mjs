// Broadcast WhatsApp — logika murni supaya bisa diuji tanpa jaringan
// (`npm run test:unit`). Pengiriman sebenarnya ada di `whatsapp-outbox.ts` dan
// `broadcast-service.ts`.

import { MPR_MIN, MPR_MAX } from "../rating/mpr-core.mjs";

export { MPR_MIN, MPR_MAX };

/** Nilai kolom `type` pada `whatsapp_outbox` untuk broadcast. */
export const BROADCAST_TYPE = "broadcast";

/** Footer otomatis agar penerima tahu cara berhenti (mengikuti pola undangan). */
export const BROADCAST_FOOTER = "Balas BERHENTI untuk tidak menerima broadcast ini.";

/** Mode pemilihan penerima broadcast. */
export const BROADCAST_MODES = ["all", "communities"];

/** Panjang maksimum template pesan broadcast. */
export const BROADCAST_MAX_MESSAGE_LENGTH = 1000;

/** Nama variabel template yang didukung. */
const TEMPLATE_VARS = ["{nama}", "{komunitas}", "{situs}"];

/**
 * Normalisasi mode broadcast. Nilai tak dikenal dikembalikan sebagai "all"
 * agar pemanggil tidak perlu menangani null; pemanggil masih boleh memvalidasi
 * sendiri bila ingin menolak nilai salah.
 */
export function normalizeBroadcastMode(value) {
  if (typeof value !== "string") return "all";
  const normalized = value.trim().toLowerCase();
  return BROADCAST_MODES.includes(normalized) ? normalized : "all";
}

/**
 * Baca rentang rating MPR. Input non-angka/kosong dianggap tanpa batas.
 * Nilai di luar skala MPR di-clamp, dan `min > max` ditukar otomatis.
 */
export function parseRatingRange(min, max) {
  const toNumber = (value) => {
    // Kosong berarti "tanpa batas". Tanpa penjagaan ini `Number(null)`/`Number("")`
    // bernilai 0, sehingga filter kosong justru menyaring semua pemain keluar.
    if (value === null || value === undefined) return null;
    if (typeof value === "string" && value.trim() === "") return null;
    if (typeof value === "boolean") return null;
    const number = Number(value);
    return Number.isFinite(number) ? Math.trunc(number) : null;
  };
  let minValue = toNumber(min);
  let maxValue = toNumber(max);
  if (minValue !== null) minValue = Math.min(Math.max(minValue, MPR_MIN), MPR_MAX);
  if (maxValue !== null) maxValue = Math.min(Math.max(maxValue, MPR_MIN), MPR_MAX);
  if (minValue !== null && maxValue !== null && minValue > maxValue) {
    [minValue, maxValue] = [maxValue, minValue];
  }
  return { min: minValue, max: maxValue };
}

/** True bila rating pemain berada dalam rentang [min, max] (inklusif). */
export function isWithinRatingRange(rating, range) {
  if (!range) return true;
  const { min, max } = range;
  if (min === null && max === null) return true;
  if (typeof rating !== "number" || !Number.isFinite(rating)) return false;
  if (min !== null && rating < min) return false;
  if (max !== null && rating > max) return false;
  return true;
}

/**
 * Hapus duplikat penerima berdasarkan `userId`, mempertahankan urutan pertama.
 * Dipakai ketika beberapa komunitas dipilih dan seorang pemain ada di lebih
 * dari satu komunitas.
 */
export function dedupeRecipients(recipients) {
  const seen = new Set();
  const result = [];
  for (const recipient of recipients) {
    if (!recipient || typeof recipient.userId !== "string" || !recipient.userId) continue;
    if (seen.has(recipient.userId)) continue;
    seen.add(recipient.userId);
    result.push(recipient);
  }
  return result;
}

/**
 * Terapkan rentang rating pada daftar penerima: yang lolos ditandai eligible,
 * yang tidak ditandai skipped dengan alasan. Penerima tanpa nomor / opt-out
 * tetap ditandai skipped sesuai `eligible` bawaan.
 */
export function filterRecipientsByRating(recipients, range) {
  return recipients.map((recipient) => {
    if (!recipient.eligible) return recipient;
    if (isWithinRatingRange(recipient.rating, range)) return recipient;
    return {
      ...recipient,
      eligible: false,
      reason: "rating-di-luar-rentang",
    };
  });
}

/**
 * Ganti variabel template pesan broadcast. Variabel yang tidak dikenal dibiarkan
 * apa adanya; nilai null dirender sebagai string kosong.
 */
export function renderBroadcastTemplate(template, values = {}) {
  if (typeof template !== "string") return "";
  const replacements = {
    "{nama}": values.name ?? "",
    "{komunitas}": values.communityName ?? "",
    "{situs}": values.siteUrl ?? "",
  };
  let body = template;
  for (const variable of TEMPLATE_VARS) {
    const value = replacements[variable] ?? "";
    body = body.split(variable).join(value);
  }
  return body;
}

/**
 * Susun body pesan broadcast: template pengguna + footer berhenti. Template
 * kosong dianggap tidak sah.
 */
export function buildBroadcastBody(template) {
  if (typeof template !== "string" || !template.trim()) return "";
  return `${template.trim()}\n\n${BROADCAST_FOOTER}`;
}

/**
 * Validasi input broadcast sebelum diproses. Mengembalikan objek yang sama
 * dengan `ok` dan daftar kesalahan yang bisa dibaca pengguna (Bahasa Indonesia).
 */
export function validateBroadcastInput(input) {
  const errors = [];
  const mode = normalizeBroadcastMode(input?.mode);
  const message = typeof input?.message === "string" ? input.message.trim() : "";

  if (!BROADCAST_MODES.includes(mode)) {
    errors.push("Mode broadcast tidak valid.");
  }
  if (!message) {
    errors.push("Pesan broadcast wajib diisi.");
  } else if (message.length > BROADCAST_MAX_MESSAGE_LENGTH) {
    errors.push(`Pesan maksimal ${BROADCAST_MAX_MESSAGE_LENGTH} karakter.`);
  }
  if (mode === "communities") {
    const ids = Array.isArray(input?.communityIds)
      ? input.communityIds.filter((id) => typeof id === "string" && id.trim())
      : [];
    if (ids.length === 0) {
      errors.push("Pilih minimal satu komunitas untuk broadcast komunitas.");
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    mode,
    message,
    communityIds: Array.isArray(input?.communityIds)
      ? Array.from(
          new Set(
            input.communityIds.filter(
              (id) => typeof id === "string" && id.trim()
            )
          )
        )
      : [],
    ratingRange: parseRatingRange(input?.ratingMin, input?.ratingMax),
  };
}

/**
 * Ringkasan penerima untuk UI pratinjau: jumlah eligible, dilewati, dan total.
 * `reason` dihitung per alasan agar UI bisa menampilkan rincian.
 */
export function summarizeRecipients(recipients) {
  const eligible = [];
  const skipped = [];
  for (const recipient of recipients) {
    if (recipient.eligible) eligible.push(recipient);
    else skipped.push(recipient);
  }
  return { eligibleCount: eligible.length, skippedCount: skipped.length };
}
