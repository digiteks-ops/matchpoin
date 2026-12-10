import React from "react";
import Link from "next/link";
import { Logo } from "./logo";
import { SocialLinks } from "./social-links";
import { MapPin, Heart, User, LogIn, UserPlus, Trophy, Users } from "lucide-react";
import { createClient } from "@/lib/supabase/server";

const mainLinks = [
  { href: "/", label: "Beranda" },
  { href: "/players", label: "Cari Pemain (Direktori)" },
  { href: "/leaderboard", label: "Leaderboard" },
];

const accountLinks = [
  { href: "/profile", label: "Profil Saya", icon: User },
  { href: "/player", label: "Dasbor Pemain", icon: Heart },
  { href: "/tournament", label: "Turnamen", icon: Trophy },
  { href: "/communities", label: "Liga Komunitas", icon: Users },
];

const legalLinks = [
  { href: "/privacy", label: "Kebijakan Privasi" },
  { href: "/terms", label: "Ketentuan Layanan" },
  { href: "/privacy#hapus-data", label: "Hapus Data" },
];

export async function Footer() {
  const supabase = createClient();
  const { data: { user } } = await supabase.auth.getUser();

  return (
    <footer className="border-t border-line bg-ink text-white">
      <div className="page-shell py-10 md:py-14">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-8 lg:gap-12">
          {/* Brand Info */}
          <div className="min-w-0 space-y-4">
            <Logo variant="dark" />
            <p className="max-w-sm text-sm leading-relaxed text-slate-300">
              Platform matchmaking dan rating independen komunitas tenis pertama di Makassar, menghubungkan pemain untuk bertanding secara adil, terjadwal, dan kompetitif.
            </p>
            <div className="flex items-start gap-2 text-xs font-medium text-matchpoin-tennis">
              <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Fokus Peluncuran Awal: Kota Makassar, Sulawesi Selatan</span>
            </div>
            <div className="space-y-2 pt-1">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Ikuti Kami
              </p>
              <SocialLinks variant="dark" />
            </div>
          </div>

          {/* Navigasi Utama */}
          <div className="min-w-0 space-y-3">
            <h4 className="whitespace-nowrap text-xs font-bold uppercase tracking-wider text-slate-400">
              Menu Utama
            </h4>
            <ul className="space-y-2 text-sm text-slate-300">
              {mainLinks.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="whitespace-nowrap transition-colors hover:text-matchpoin-tennis"
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* AKUN SAYA - Dynamic based on auth status */}
          <div className="min-w-0 space-y-3">
            <h4 className="whitespace-nowrap text-xs font-bold uppercase tracking-wider text-slate-400">
              AKUN SAYA
            </h4>
            {user ? (
              <ul className="space-y-2 text-sm text-slate-300">
                {accountLinks.map((link) => {
                  const Icon = link.icon;
                  return (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="flex items-center gap-2 whitespace-nowrap transition-colors hover:text-matchpoin-tennis"
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {link.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <ul className="space-y-2 text-sm text-slate-300">
                <li>
                  <Link
                    href="/login"
                    className="flex items-center gap-2 whitespace-nowrap transition-colors hover:text-matchpoin-tennis"
                  >
                    <LogIn className="h-4 w-4 shrink-0" />
                    Masuk
                  </Link>
                </li>
                <li>
                  <Link
                    href="/register"
                    className="flex items-center gap-2 whitespace-nowrap transition-colors hover:text-matchpoin-tennis"
                  >
                    <UserPlus className="h-4 w-4 shrink-0" />
                    Daftar Gratis
                  </Link>
                </li>
              </ul>
            )}
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-10 flex flex-col gap-4 border-t border-slate-800 pt-6 text-xs text-slate-400 md:mt-12 md:flex-row md:items-center md:justify-between md:gap-6">
          <p className="whitespace-nowrap">
            &copy; {new Date().getFullYear()} MATCHPOIN. Seluruh hak cipta dilindungi.
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 md:flex-nowrap">
            {legalLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className="whitespace-nowrap transition-colors hover:text-matchpoin-tennis"
              >
                {link.label}
              </Link>
            ))}
            <span className="hidden whitespace-nowrap text-slate-600 lg:inline">
              Pantau Rating, Tingkatkan Permainan.
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
}