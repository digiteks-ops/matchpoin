export const MPR_CALIBRATION_MATCHES: number;
export const MPR_CALIBRATION_BADGE: string;
export const MPR_CALIBRATION_LABEL: string;

export function mprIsCalibrating(validMatchCount: number | string | null | undefined): boolean;
export function mprCalibrationRemaining(
  validMatchCount: number | string | null | undefined
): number;
export function mprCalibrationDescription(
  validMatchCount: number | string | null | undefined
): string;
