"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, Swords, Trophy, User, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/matches", label: "Laga", icon: Swords },
  { href: "/tournament", label: "Turnamen", icon: Trophy },
  { href: "/communities", label: "Liga", icon: Users },
  { href: "/leaderboard", label: "Peringkat", icon: BarChart3 },
  { href: "/player", label: "Profil", icon: User },
] as const;

/** Routes that own the full screen and should not show the bottom tab bar. */
const HIDDEN_PREFIXES = ["/chat", "/login", "/register", "/auth", "/admin", "/host"];

export function MobileTabBar() {
  const pathname = usePathname();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      const supabase = createClient();
      void supabase.auth.getSession().then(({ data: { session } }) => {
        setSignedIn(Boolean(session?.user));
      });
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((_event, session) => {
        setSignedIn(Boolean(session?.user));
      });
      return () => subscription.unsubscribe();
    } catch {
      setSignedIn(false);
      return undefined;
    }
  }, []);

  if (HIDDEN_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return null;
  }

  return (
    <nav
      aria-label="Navigasi utama mobile"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
    >
      <ul className="flex h-14 items-stretch">
        {ITEMS.map((item) => {
          const isProfile = item.href === "/player";
          const href = isProfile && signedIn === false ? "/login" : item.href;
          const isActive =
            pathname === item.href || pathname.startsWith(`${item.href}/`) ||
            (isProfile && (pathname.startsWith("/profile") || pathname.startsWith("/player")));
          const Icon = item.icon;

          return (
            <li key={item.href} className="min-w-0 flex-1">
              <Link
                href={href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative flex h-full min-w-0 flex-col items-center justify-center gap-0.5 px-1 transition-colors",
                  isActive ? "text-ball" : "text-slate-400 hover:text-white"
                )}
              >
                <Icon className="h-[22px] w-[22px]" strokeWidth={isActive ? 2.4 : 1.9} />
                <span className="max-w-full truncate text-[10px] font-semibold leading-none">
                  {item.label}
                </span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute inset-x-3 bottom-0 h-0.5 rounded-full",
                    isActive ? "bg-ball" : "bg-transparent"
                  )}
                />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
