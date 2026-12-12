"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { Logo } from "./logo";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { recordLastSeen } from "@/lib/services/last-seen";
import { normalizeAvatarUrl } from "@/lib/profile/avatar-core.mjs";
import type { User } from "@supabase/supabase-js";
import {
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Settings,
  Trophy,
  User as UserIcon,
  Users,
} from "lucide-react";

/**
 * Lonceng notifikasi hanya relevan untuk pengguna yang sudah login, tetapi
 * Navbar ada di root layout sehingga modulnya ikut masuk bundel awal setiap
 * halaman. Memuatnya secara lazy memangkas dependensi beratnya (date-fns,
 * radix scroll-area/separator, hook realtime) dari muatan awal.
 */
const NotificationBell = dynamic(
  () => import("@/components/notifications/notification-bell").then((mod) => mod.NotificationBell),
  {
    ssr: false,
    loading: () => <div className="h-9 w-9 animate-pulse rounded-full bg-slate-100" />,
  }
);

const NAV_LINKS = [
  { href: "/matches", label: "Pertandingan", icon: LayoutDashboard },
  { href: "/tournament", label: "Turnamen", icon: Trophy },
  { href: "/communities", label: "Liga Komunitas", icon: Users },
  { href: "/leaderboard", label: "Leaderboard", icon: LayoutDashboard },
];

function isActivePath(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function NavbarAvatar({ user, className }: { user: NavbarUser; className: string }) {
  // Foto tersimpan di database diutamakan; foto dari metadata OAuth dipakai
  // sebagai cadangan. Kandidat dicoba berurutan karena URL OAuth pihak ketiga
  // bisa kedaluwarsa (Facebook `ext`, Google `=s96-c`) dan berkas Storage bisa
  // hilang. Tanpa rantai cadangan ini, <Image> yang gagal memuat menyisakan
  // lingkaran kosong; di sini kita akhirnya kembali ke ikon pengguna.
  const candidates = [user.avatarUrl, user.avatarFallbackUrl].filter(
    (value): value is string => Boolean(value)
  );
  const [failedCount, setFailedCount] = useState(0);
  const signature = candidates.join("|");

  // Sumber berganti (mis. setelah unggah foto baru) → mulai dari kandidat utama.
  useEffect(() => {
    setFailedCount(0);
  }, [signature]);

  const current = candidates[failedCount] ?? null;

  return (
    <span
      className={`flex items-center justify-center overflow-hidden rounded-full bg-ink text-ball ${className}`}
    >
      {current ? (
        <Image
          src={current}
          alt={user.name || "Foto profil"}
          width={40}
          height={40}
          className="h-full w-full rounded-full object-cover"
          onError={() => setFailedCount((count) => count + 1)}
        />
      ) : (
        <UserIcon className="h-4 w-4" />
      )}
    </span>
  );
}

interface NavbarUser {
  id: string;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
  /** Foto dari metadata OAuth, dipakai bila `avatarUrl` gagal dimuat. */
  avatarFallbackUrl: string | null;
}

export function Navbar() {
  const pathname = usePathname();
  const [user, setUser] = useState<NavbarUser | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [userDropdown, setUserDropdown] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const supabase = createClient();

      const loadRoles = async (userId: string) => {
        try {
          const { data } = await supabase.rpc("get_user_roles", { p_user_id: userId });
          const roles = Array.isArray(data) ? (data as string[]) : [];
          setIsAdmin(roles.includes("admin") || roles.includes("super_admin"));
        } catch {
          setIsAdmin(false);
        }
      };

      const loadUser = async (sessionUser: User) => {
        const metadata = sessionUser.user_metadata as Record<string, unknown> | undefined;
        const baseName =
          (typeof metadata?.full_name === "string" && metadata.full_name) ||
          (typeof metadata?.name === "string" && metadata.name) ||
          null;
        const baseAvatar =
          normalizeAvatarUrl(metadata?.avatar_url) ?? normalizeAvatarUrl(metadata?.picture);

        // Foto profil tersimpan di tabel `users`; metadata OAuth hanya cadangan
        // untuk pengguna yang login lewat penyedia pihak ketiga.
        let profile: NavbarUser = {
          id: sessionUser.id,
          name: baseName,
          email: sessionUser.email ?? null,
          avatarUrl: baseAvatar,
          avatarFallbackUrl: null,
        };
        try {
          const { data } = await supabase
            .from("users")
            .select("full_name, avatar_url")
            .eq("id", sessionUser.id)
            .maybeSingle();
          if (data) {
            profile = {
              ...profile,
              name: data.full_name || profile.name,
              // Baris profil yang punya foto menjadi kandidat utama; foto OAuth
              // tetap disimpan sebagai cadangan bila berkasnya gagal dimuat.
              avatarUrl: normalizeAvatarUrl(data.avatar_url) ?? profile.avatarUrl,
              avatarFallbackUrl: profile.avatarUrl,
            };
          }
        } catch {
          // Keep the metadata fallback when the profile row is unavailable.
        }
        setUser(profile);
      };

      // `getSession()` membaca sesi dari cookie/localStorage tanpa memanggil
      // server Auth, sedangkan `getUser()` menambah satu putaran jaringan di
      // setiap pemuatan halaman. Otorisasi tetap ditegakkan di server.
      supabase.auth.getSession().then(({ data: { session } }) => {
        const sessionUser = session?.user ?? null;
        setUser(null);
        if (sessionUser) {
          void loadUser(sessionUser);
          void loadRoles(sessionUser.id);
          // Sesi yang dipulihkan dari cookie tidak melewati halaman login, jadi
          // "terakhir login" juga dicatat di sini (di-throttle 30 menit).
          void recordLastSeen(sessionUser.id);
        }
        setLoading(false);
      });

      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange((event, session) => {
        if (session?.user) {
          void loadUser(session.user);
          void loadRoles(session.user.id);
          // Halaman login sudah mencatat dengan `force`; di sini cukup throttle
          // supaya refresh token tidak menulis ke database terus-menerus.
          if (event === "SIGNED_IN") void recordLastSeen(session.user.id);
        } else {
          setUser(null);
          setIsAdmin(false);
        }
      });

      return () => {
        subscription.unsubscribe();
      };
    } catch {
      setLoading(false);
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (!userDropdown) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setUserDropdown(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [userDropdown]);

  const handleLogout = async () => {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch (err) {
      // The server logout route also clears the session cookies, so continue.
      console.error("Gagal logout:", err);
    } finally {
      setUser(null);
      setIsAdmin(false);
      setUserDropdown(false);
      // Full navigation so the App Router hits the logout Route Handler; a
      // client-side router.push to a route handler can render a 404.
      window.location.assign("/auth/logout");
    }
  };

  const dashboardHref = "/player";
  const profileHref = "/profile";
  const loginHref = "/login";
  const registerHref = "/register";

  return (
    <header className="sticky top-0 z-50 w-full border-b border-line bg-paper/95 pt-[env(safe-area-inset-top)] backdrop-blur-md">
      <div className="page-shell flex h-14 items-center justify-between gap-2 sm:gap-3 md:h-16">
        <div className="flex min-w-0 items-center gap-4 md:gap-6">
          <Logo className="shrink-0" />

          <nav
            className="hidden items-center gap-1 md:flex"
            aria-label="Navigasi utama"
          >
            {NAV_LINKS.map((link) => {
              const active = isActivePath(pathname, link.href);
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  aria-current={active ? "page" : undefined}
                  className={`relative rounded-lg px-3 py-1.5 text-sm font-semibold transition-colors ${
                    active
                      ? "bg-matchpoin-navy-50 font-bold text-ink"
                      : "text-slate-600 hover:text-ink"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          {loading ? (
            <div className="h-9 w-24 animate-pulse rounded-full bg-slate-100" />
          ) : user ? (
            <>
              <NotificationBell />

              <div ref={menuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setUserDropdown((open) => !open)}
                  aria-haspopup="menu"
                  aria-expanded={userDropdown}
                  aria-label="Menu akun"
                  className="flex h-9 items-center gap-1.5 rounded-full pl-0.5 pr-1 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-win focus-visible:ring-offset-2"
                >
                  <NavbarAvatar user={user} className="h-8 w-8" />
                  <ChevronDown className="hidden h-3.5 w-3.5 text-slate-500 md:block" />
                </button>

                {userDropdown && (
                  <div
                    role="menu"
                    className="absolute right-0 top-full mt-2 w-56 overflow-hidden rounded-2xl border border-line bg-paper py-1 shadow-lg shadow-slate-900/10"
                  >
                    <div className="flex items-center gap-2.5 border-b border-line px-3 py-2.5">
                      <NavbarAvatar user={user} className="h-9 w-9 shrink-0" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink">
                          {user.name || "Pemain MATCHPOIN"}
                        </p>
                        {user.email && (
                          <p className="truncate text-[11px] text-slate-500">{user.email}</p>
                        )}
                      </div>
                    </div>
                    {isAdmin ? (
                      <Link
                        role="menuitem"
                        href="/admin"
                        onClick={() => setUserDropdown(false)}
                        className="flex items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-court"
                      >
                        <Settings className="h-4 w-4" />
                        Dasbor Admin
                      </Link>
                    ) : (
                      <Link
                        role="menuitem"
                        href={dashboardHref}
                        onClick={() => setUserDropdown(false)}
                        className="flex items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-court"
                      >
                        <LayoutDashboard className="h-4 w-4" />
                        Dasbor
                      </Link>
                    )}
                    <Link
                      role="menuitem"
                      href={profileHref}
                      onClick={() => setUserDropdown(false)}
                      className="flex items-center gap-2 px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-court"
                    >
                      <UserIcon className="h-4 w-4" />
                      Profil
                    </Link>
                    <button
                      role="menuitem"
                      type="button"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-semibold text-danger hover:bg-red-50"
                    >
                      <LogOut className="h-4 w-4" />
                      Keluar
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-1 sm:gap-2">
              <Link
                href={loginHref}
                className="whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-court hover:text-ink sm:px-3 sm:py-2 sm:text-sm"
              >
                Masuk
              </Link>
              <Link href={registerHref}>
                <Button variant="tennis" size="sm" className="whitespace-nowrap rounded-full px-3 text-xs sm:px-4 sm:text-sm">
                  Daftar Gratis
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
