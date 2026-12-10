interface CollapsibleSectionProps {
  children: React.ReactNode;
  defaultOpen?: boolean;
}

/**
 * Section dropdown for /matches/mine. Closed by default so every screen starts
 * from the section list and no group flashes open on mount; callers can open a
 * specific section (e.g. upcoming) explicitly.
 */
export function CollapsibleSection({ children, defaultOpen = false }: CollapsibleSectionProps) {
  return (
    <details className="group space-y-3" open={defaultOpen}>
      {children}
    </details>
  );
}