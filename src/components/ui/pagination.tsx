import React from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { paginationItems } from "@/lib/players/pagination";

interface PaginationProps {
  page: number;
  totalPages: number;
  /** Membuat URL untuk halaman tujuan; parameter pencarian/filter tetap ikut. */
  hrefForPage: (page: number) => string;
  className?: string;
}

const baseItem =
  "inline-flex h-9 min-w-9 items-center justify-center rounded-lg border px-2.5 text-xs font-semibold transition-colors";
const enabledItem =
  "border-slate-200 bg-white text-slate-600 hover:border-matchpoin-tennis hover:text-matchpoin-navy";
const activeItem = "border-matchpoin-navy bg-matchpoin-navy text-white";
const disabledItem = "border-slate-100 bg-slate-50 text-slate-300 pointer-events-none";

/**
 * Navigasi halaman berbasis tautan: URL ikut berubah sehingga bisa dibagikan
 * dan tombol back browser tetap bekerja. Tidak tampil bila hanya 1 halaman.
 */
export function Pagination({ page, totalPages, hrefForPage, className }: PaginationProps) {
  if (totalPages <= 1) return null;

  const current = Math.min(Math.max(1, page), totalPages);

  return (
    <nav
      aria-label="Navigasi halaman"
      className={cn("flex flex-wrap items-center justify-center gap-1.5", className)}
    >
      {current > 1 ? (
        <Link
          href={hrefForPage(current - 1)}
          aria-label="Halaman sebelumnya"
          className={cn(baseItem, enabledItem, "gap-1")}
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Sebelumnya</span>
        </Link>
      ) : (
        <span
          aria-disabled="true"
          className={cn(baseItem, disabledItem, "gap-1")}
        >
          <ChevronLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Sebelumnya</span>
        </span>
      )}

      {paginationItems(current, totalPages).map((item, index) =>
        item === "ellipsis" ? (
          <span
            key={`ellipsis-${index}`}
            aria-hidden="true"
            className="inline-flex h-9 min-w-9 items-center justify-center text-xs font-semibold text-slate-400"
          >
            …
          </span>
        ) : item === current ? (
          <span
            key={item}
            aria-current="page"
            className={cn(baseItem, activeItem)}
          >
            {item}
          </span>
        ) : (
          <Link
            key={item}
            href={hrefForPage(item)}
            aria-label={`Halaman ${item}`}
            className={cn(baseItem, enabledItem)}
          >
            {item}
          </Link>
        )
      )}

      {current < totalPages ? (
        <Link
          href={hrefForPage(current + 1)}
          aria-label="Halaman berikutnya"
          className={cn(baseItem, enabledItem, "gap-1")}
        >
          <span className="hidden sm:inline">Berikutnya</span>
          <ChevronRight className="h-4 w-4" />
        </Link>
      ) : (
        <span
          aria-disabled="true"
          className={cn(baseItem, disabledItem, "gap-1")}
        >
          <span className="hidden sm:inline">Berikutnya</span>
          <ChevronRight className="h-4 w-4" />
        </span>
      )}
    </nav>
  );
}