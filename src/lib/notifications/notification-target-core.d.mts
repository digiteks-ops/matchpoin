export interface NotificationTargetInput {
  type?: string | null;
  referenceId?: string | null;
  data?: Record<string, unknown> | null;
}

export function resolveNotificationTarget(
  notification: NotificationTargetInput | null | undefined
): string | null;
