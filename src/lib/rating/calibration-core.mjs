// Status Kalibrasi MPR.
//
// MPR awal pemain berasal dari PENILAIAN DIRI SENDIRI saat mendaftar (kategori
// yang dipilih). Selama MPR belum didukung cukup banyak hasil pertandingan,
// angkanya ditandai "K" (Kalibrasi) di samping nama pemain. Setelah
// MPR_CALIBRATION_MATCHES pertandingan valid, tanda K hilang dan MPR
// sepenuhnya mengikuti hasil pertandingan.
//
// Satu sumber kebenaran untuk ambang 3 laga ini dipakai bersama oleh
// leaderboard, direktori pemain, dan halaman profil.

/** Jumlah pertandingan valid sampai status Kalibrasi berakhir. */
export const MPR_CALIBRATION_MATCHES = 3;

/** Huruf penanda status Kalibrasi di samping nama pemain. */
export const MPR_CALIBRATION_BADGE = "K";

/** Nama status yang ditampilkan ke pengguna. */
export const MPR_CALIBRATION_LABEL = "Kalibrasi";

function toCount(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.floor(numeric) : 0;
}

/**
 * True selama MPR pemain masih berstatus Kalibrasi, yaitu belum menyelesaikan
 * MPR_CALIBRATION_MATCHES pertandingan valid.
 */
export function mprIsCalibrating(validMatchCount) {
  return toCount(validMatchCount) < MPR_CALIBRATION_MATCHES;
}

/** Sisa pertandingan valid sebelum status Kalibrasi berakhir (0 bila sudah lepas). */
export function mprCalibrationRemaining(validMatchCount) {
  return Math.max(0, MPR_CALIBRATION_MATCHES - toCount(validMatchCount));
}

/**
 * Kalimat penjelas untuk tooltip/label, mis.
 * "Kalibrasi: MPR dari penilaian diri sendiri, 2 pertandingan valid lagi."
 */
export function mprCalibrationDescription(validMatchCount) {
  if (!mprIsCalibrating(validMatchCount)) {
    return "MPR sudah mengikuti hasil pertandingan valid.";
  }
  const remaining = mprCalibrationRemaining(validMatchCount);
  return `Kalibrasi: MPR dari penilaian diri sendiri, ${remaining} pertandingan valid lagi.`;
}
