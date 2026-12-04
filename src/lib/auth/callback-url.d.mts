/** Path formulir ganti kata sandi. */
export const PASSWORD_RECOVERY_PATH: string;

/** Halaman cadangan yang menukar token verifikasi email di browser. */
export const EMAIL_VERIFICATION_PATH: string;

/** URL callback OAuth/verifikasi/pemulihan yang aman (hanya path internal). */
export function buildAuthCallbackUrl(origin: string, next?: string): string;

/** Path tujuan setelah pemulihan kata sandi selesai. */
export function passwordRecoveryNext(): string;
