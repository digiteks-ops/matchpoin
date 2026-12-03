"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export interface AdminNavItem {
  href: string;
  label: string;
  icon: ReactNode;
}

/**
 * Navigasi area admin. Di mobile memakai grid dua kolom dengan lebar sel yang
 * sama supaya semua tombol lurus (sebelumnya deretan flex `shrink-0` membuat
 * lebar tiap menu berbeda dan harus digeser ke samping).
 */
export function AdminNav({ items }: { items: AdminNavItem[] }) {
  const pathname = usePathname();

  return (
    <nav className="page-shell grid grid-cols-2 gap-1.5 pb-3 sm:flex sm:flex-wrap sm:items-center">
      {items.map((item) => {
        const isActive =
          item.href === "/admin" ? pathname === "/admin" : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={isActive ? "page" : undefined}
            className={`inline-flex min-w-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold leading-tight transition-colors ${
              isActive
                ? "bg-white/15 text-white ring-1 ring-white/20"
                : "text-slate-200 hover:bg-white/10 hover:text-white"
            }`}
          >
            {item.icon}
            <span className="min-w-0 break-words">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
