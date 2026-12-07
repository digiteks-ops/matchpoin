"use client";

import { useEffect, useRef } from "react";

interface CollapsibleSectionProps {
  /** Whether the section should be open on desktop widths. */
  defaultOpen: boolean;
  children: React.ReactNode;
}

/**
 * Section dropdown for /matches/mine. Rendered closed so mobile (the primary
 * target) never flashes an open section; desktop widths open it after mount
 * when `defaultOpen` is true.
 */
export function CollapsibleSection({ defaultOpen, children }: CollapsibleSectionProps) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!window.matchMedia("(max-width: 767px)").matches) {
      el.open = defaultOpen;
    }
  }, [defaultOpen]);

  return (
    <details ref={ref} className="group space-y-3">
      {children}
    </details>
  );
}