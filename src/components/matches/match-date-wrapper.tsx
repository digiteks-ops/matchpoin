"use client";

import { useEffect, useState } from "react";
import { Calendar } from "lucide-react";
import { cn } from "@/lib/utils";
import { todayInPlatformTimeZone } from "@/lib/utils";

interface MatchDateAwareWrapperProps {
  /** Full match list from the server. */
  children: React.ReactNode;
  /** All match dates from the fetched list, serialized server-side. */
  matchDates: string[];
  /** Whether the user has an active date filter (server-driven). */
  hasDateFilter: boolean;
  className?: string;
}

/**
 * On mobile (<md), when no date filter is active, hides matches whose date
 * is not today (WITA). Shows a subtle hint so the user knows to open the
 * date filter for other days. Desktop renders all matches unconditionally.
 */
export function MatchDateAwareWrapper({
  children,
  matchDates,
  hasDateFilter,
  className,
}: MatchDateAwareWrapperProps) {
  const [isMobile, setIsMobile] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia("(max-width: 767px)");
    setIsMobile(mql.matches);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mql.addEventListener("change", handler);
    return () => mql.removeEventListener("change", handler);
  }, []);

  // If there's a date filter or we're on desktop, pass through unchanged.
  if (!isMobile || hasDateFilter) {
    return <div className={className}>{children}</div>;
  }

  // Compute today once on the client.
  const today = todayInPlatformTimeZone();
  const hasNonToday = matchDates.some((d) => d !== today);

  return (
    <div className={cn("space-y-3", className)}>
      {hasNonToday && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Menampilkan pertandingan hari ini saja. Buka filter tanggal untuk melihat hari
            lainnya.
          </span>
        </div>
      )}
      <TodayOnlyFilter matchDates={matchDates}>{children}</TodayOnlyFilter>
    </div>
  );
}

/**
 * Client-only wrapper that uses CSS to hide non-today match cards on mobile.
 * Each card must carry a `data-match-date` attribute. We use the :has() or
 * attribute selectors via inline style injection for zero-JS filtering.
 */
function TodayOnlyFilter({
  matchDates,
  children,
}: {
  matchDates: string[];
  children: React.ReactNode;
}) {
  // Build a set of unique non-today dates so we can generate hide rules.
  const today = todayInPlatformTimeZone();
  const otherDates: string[] = [];
  const seen = new Set<string>();
  for (const d of matchDates) {
    if (d !== today && !seen.has(d)) {
      seen.add(d);
      otherDates.push(d);
    }
  }

  if (otherDates.length === 0) {
    return <>{children}</>;
  }

  // Generate a <style> tag that hides cards with non-today dates on mobile only.
  // Each card in the parent must have `data-match-date="YYYY-MM-DD"`.
  const rules = otherDates
    .map((d) => `@media (max-width: 767px) { [data-match-date="${d}"] { display: none !important; } }`)
    .join("\n");

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: rules }} />
      {children}
    </>
  );
}