export const OPEN_CHAT_EVENT = "matchpoin:open-chat";

export interface OpenChatDetail {
  /** Directly open this conversation in the widget. */
  conversationId?: string;
  /** Otherwise open the conversation list or the player/host search. */
  view?: "list" | "search";
}

let pendingOpen: OpenChatDetail | null = null;

/**
 * Opens the floating chat widget from anywhere in the app (navbar, match
 * detail, etc.). The widget listens for this window event, so callers do not
 * need to share React state with the root layout.
 */
export function openChatWidget(detail: OpenChatDetail = {}): void {
  // Keep the request until the lazily loaded widget mounts, otherwise a click
  // that lands before its chunk is ready would be lost.
  pendingOpen = detail;
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<OpenChatDetail>(OPEN_CHAT_EVENT, { detail }));
}

/** Returns and clears an open request that arrived before the widget mounted. */
export function consumePendingOpenChat(): OpenChatDetail | null {
  const detail = pendingOpen;
  pendingOpen = null;
  return detail;
}