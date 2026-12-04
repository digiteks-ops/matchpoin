export declare const RESEND_COOLDOWN_SECONDS: number;

export declare function resendCooldownRemaining(
  lastSentAt: number | null | undefined,
  now?: number
): number;

export declare function mapResendError(message: unknown): string;

export declare function isEmailNotConfirmedError(message: unknown): boolean;
