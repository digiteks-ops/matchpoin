"use client";

import dynamic from "next/dynamic";

/**
 * Loads the floating chat only after hydration. The widget lives in the root
 * layout, so keeping it out of the initial bundle mirrors the notification
 * bell strategy and leaves first paint untouched.
 */
const FloatingChatWidget = dynamic(
  () => import("./floating-chat-widget").then((mod) => mod.FloatingChatWidget),
  { ssr: false }
);

export function FloatingChatLoader() {
  return <FloatingChatWidget />;
}