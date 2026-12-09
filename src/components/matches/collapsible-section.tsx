interface CollapsibleSectionProps {
  children: React.ReactNode;
}

/**
 * Section dropdown for /matches/mine. Always rendered closed so every screen
 * starts from the section list and no group flashes open on mount.
 */
export function CollapsibleSection({ children }: CollapsibleSectionProps) {
  return (
    <details className="group space-y-3">
      {children}
    </details>
  );
}
