import {
  MPR_CALIBRATION_BADGE,
  MPR_CALIBRATION_LABEL,
  mprCalibrationDescription,
  mprIsCalibrating,
} from "@/lib/rating/calibration-core.mjs";

interface CalibrationBadgeProps {
  /** Jumlah pertandingan valid pemain (rating.valid_match_count). */
  validMatchCount: number | string | null | undefined;
  className?: string;
}

/**
 * Tanda "K" (Kalibrasi) di samping nama pemain yang MPR-nya masih berasal dari
 * penilaian diri sendiri, yaitu belum menyelesaikan 3 pertandingan valid.
 * Setelah 3 laga valid, tanda ini hilang dengan sendirinya.
 */
export function CalibrationBadge({ validMatchCount, className = "" }: CalibrationBadgeProps) {
  if (!mprIsCalibrating(validMatchCount)) return null;
  return (
    <span
      title={mprCalibrationDescription(validMatchCount)}
      aria-label={`Status ${MPR_CALIBRATION_LABEL} MPR`}
      className={`inline-flex shrink-0 items-center justify-center rounded border border-amber-300 bg-amber-50 px-1 text-[9px] font-bold leading-4 text-amber-700 ${className}`}
    >
      {MPR_CALIBRATION_BADGE}
    </span>
  );
}

interface CalibrationNoteProps {
  validMatchCount: number | string | null | undefined;
  className?: string;
}

/**
 * Kalimat penjelas status Kalibrasi untuk kartu MPR (profil/dasbor).
 * Tidak merender apa pun setelah pemain punya 3 pertandingan valid.
 */
export function CalibrationNote({ validMatchCount, className = "" }: CalibrationNoteProps) {
  if (!mprIsCalibrating(validMatchCount)) return null;
  return (
    <p className={`text-[11px] leading-snug text-amber-700 ${className}`}>
      <strong className="font-bold">{MPR_CALIBRATION_LABEL} (K):</strong>{" "}
      {mprCalibrationDescription(validMatchCount).replace(/^Kalibrasi: /, "")}
    </p>
  );
}
