import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Users,
  Calendar,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  TrendingUp,
  MapPin,
  Flame,
  UserPlus,
  Search,
  Sparkles,
} from "lucide-react";
import { RATING_TIERS } from "@/lib/rating/rating-tier-core.mjs";
import { SocialLinks } from "@/components/layout/social-links";

// Canonical hanya untuk beranda; halaman lain memakai URL-nya masing-masing.
export const metadata = {
  alternates: { canonical: "/" },
};

export default function HomePage() {
  const ratingLevelTone: Record<string, string> = {
    novice: "bg-sky-500",
    beginner: "bg-blue-600",
    intermediate: "bg-win",
    "upper-intermediate": "bg-amber-600",
    advanced: "bg-rose-600",
  };
  const ratingLevels = RATING_TIERS.map((tier) => ({
    category: tier.label,
    range: tier.rangeLabel ?? `${tier.min} – ${tier.max}`,
    desc: tier.description,
    tone: ratingLevelTone[tier.level] ?? ratingLevelTone.beginner,
  }));

  const quickFilters = [
    { label: "Semua Match", href: "/matches", active: true },
    { label: "Cari Pemain", href: "/players", active: false },
    { label: "Singles", href: "/matches", active: false },
    { label: "Doubles Fun", href: "/matches", active: false },
    { label: "Komunitas", href: "/communities", active: false },
    { label: "Leaderboard", href: "/leaderboard", active: false },
  ];

  return (
    <div className="flex flex-col">
      {/* Clubhouse Top Action & Filter Strip */}
      <section className="border-b border-line bg-paper py-5">
        <div className="page-shell space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Link
              href="/players"
              className="flex flex-1 max-w-xl items-center gap-2.5 rounded-full border border-line bg-court px-4 py-2.5 text-sm text-slate-500 transition-colors hover:border-win/40 hover:text-ink"
            >
              <Search className="h-4 w-4 shrink-0 text-win" />
              <span className="truncate">
                Cari pemain, lapangan, atau komunitas tenis di Makassar...
              </span>
            </Link>
            <div className="flex items-center gap-2">
              <Link href="/matches/new">
                <Button variant="default" className="rounded-full px-5">
                  + Ajak Main
                </Button>
              </Link>
              <Link href="/register">
                <Button variant="tennis" className="rounded-full px-5">
                  Daftar Gratis
                </Button>
              </Link>
            </div>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {quickFilters.map((chip) => (
              <Link
                key={chip.label}
                href={chip.href}
                className={`whitespace-nowrap rounded-full border px-4 py-1.5 text-xs font-semibold transition-colors ${
                  chip.active
                    ? "border-[#0B1F44] bg-[#0B1F44] text-ball"
                    : "border-line bg-paper text-slate-700 hover:bg-court"
                }`}
              >
                {chip.label}
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Clubhouse Hero */}
      <section className="py-8 md:py-12">
        <div className="page-shell grid gap-6 lg:grid-cols-[1.2fr_0.8fr] lg:items-stretch">
          <div className="clubhouse-card flex flex-col justify-between p-6 sm:p-8">
            <div className="space-y-5">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#E8F5EE] px-3.5 py-1 text-xs font-bold text-[#0E7C4A]">
                <Sparkles className="h-3.5 w-3.5" />
                Social Clubhouse • Komunitas Tenis Makassar
              </div>

              <h1 className="font-heading text-3xl font-extrabold leading-[1.08] tracking-tight text-ink sm:text-5xl">
                Cari Lawan, Main Bareng, Pantau Rating MPR.
              </h1>

              <p className="max-w-xl text-base leading-relaxed text-slate-600">
                Temukan teman sparring selevel di Makassar, gabung sesi open match singles atau
                doubles, dan catat perkembangan rating resmimu setiap minggu.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href="/register">
                  <Button variant="tennis" size="lg" className="gap-2 rounded-full px-6">
                    Mulai Main Gratis
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/players">
                  <Button variant="outline" size="lg" className="rounded-full px-6">
                    Lihat Direktori Pemain
                  </Button>
                </Link>
              </div>
            </div>

            <dl className="mt-8 grid grid-cols-3 gap-4 border-t border-line pt-5">
              <div>
                <dt className="eyebrow">Skala MPR</dt>
                <dd className="stat-num mt-0.5 text-2xl text-ink sm:text-3xl">0–4.999</dd>
              </div>
              <div>
                <dt className="eyebrow">Kategori</dt>
                <dd className="stat-num mt-0.5 text-2xl text-win sm:text-3xl">5 Level</dd>
              </div>
              <div>
                <dt className="eyebrow">Kota</dt>
                <dd className="stat-num mt-0.5 text-2xl text-ink sm:text-3xl">Makassar</dd>
              </div>
            </dl>
          </div>

          {/* Clubhouse Rating Summary Card */}
          <div className="clubhouse-card flex flex-col justify-between bg-[#0B1F44] p-6 text-white sm:p-7">
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-ball px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-[#0B1F44]">
                  MPR System
                </span>
                <span className="text-xs font-semibold text-slate-300">Terverifikasi 24 Jam</span>
              </div>
              <div className="mt-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Skala Rating Resmi
                </p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="stat-num text-5xl font-bold text-white">4.999</span>
                  <span className="text-xs font-bold uppercase tracking-widest text-ball">
                    Maks
                  </span>
                </div>
              </div>
            </div>

            <div className="my-5 space-y-2.5 border-t border-white/10 pt-4">
              {ratingLevels.map((lvl) => (
                <div key={lvl.category} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-slate-200">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${lvl.tone}`} />
                    <span className="truncate">{lvl.category}</span>
                  </span>
                  <span className="stat-num shrink-0 text-sm text-white">{lvl.range}</span>
                </div>
              ))}
            </div>

            <Link href="/leaderboard">
              <Button variant="tennis" className="w-full rounded-xl">
                Buka Leaderboard Makassar →
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Open Match Feed Preview (Clubhouse Style) */}
      <section className="py-6 md:py-10">
        <div className="page-shell space-y-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-heading text-xl font-extrabold text-ink sm:text-2xl">
                Alur Main di Clubhouse
              </h2>
              <p className="text-sm text-slate-600">
                Dari cari lawan sampai naik peringkat, semuanya serba cepat.
              </p>
            </div>
            <Link
              href="/matches"
              className="text-sm font-bold text-win hover:underline"
            >
              Lihat Semua Match →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="clubhouse-card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[#E8F5EE] px-3 py-1 text-xs font-bold text-win">
                    01 • Direktori
                  </span>
                  <Users className="h-5 w-5 text-win" />
                </div>
                <h3 className="mt-4 text-lg font-extrabold text-ink">Temukan Lawan Seimbang</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Filter pemain berdasarkan MPR, gaya main, dan jadwal luang di Makassar.
                </p>
              </div>
              <Link href="/players" className="mt-5">
                <Button variant="secondary" className="w-full rounded-xl font-bold">
                  Cari Pemain
                </Button>
              </Link>
            </div>

            <div className="clubhouse-card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[#EEF2FF] px-3 py-1 text-xs font-bold text-indigo-700">
                    02 • Open Match
                  </span>
                  <Calendar className="h-5 w-5 text-indigo-600" />
                </div>
                <h3 className="mt-4 text-lg font-extrabold text-ink">Buat atau Join Match</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Pilih Singles atau Doubles, tentukan lapangan, dan undang teman 1-klik.
                </p>
              </div>
              <Link href="/matches" className="mt-5">
                <Button variant="tennis" className="w-full rounded-xl">
                  Join Match
                </Button>
              </Link>
            </div>

            <div className="clubhouse-card flex flex-col justify-between p-5">
              <div>
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-amber-50 px-3 py-1 text-xs font-bold text-amber-700">
                    03 • Rating MPR
                  </span>
                  <TrendingUp className="h-5 w-5 text-amber-600" />
                </div>
                <h3 className="mt-4 text-lg font-extrabold text-ink">Verifikasi & Naik Tier</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  Unggah skor dan foto pertandingan; MPR otomatis terhitung setelah konfirmasi.
                </p>
              </div>
              <Link href="/leaderboard" className="mt-5">
                <Button variant="secondary" className="w-full rounded-xl font-bold">
                  Pantau Peringkat
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* MPR Ladder */}
      <section className="py-10 md:py-14">
        <div className="page-shell">
          <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow text-win">Tangga MPR</p>
              <h2 className="mt-1 font-heading text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                Lima Tingkatan Rating
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-win" />
              Rating awal dari penilaian diri sendiri.
            </div>
          </div>

          <div className="clubhouse-card overflow-hidden">
            {ratingLevels.map((lvl) => (
              <div
                key={lvl.category}
                className="flex items-center gap-4 border-b border-line px-5 py-4 last:border-b-0 sm:px-6"
              >
                <span className={`h-8 w-1.5 shrink-0 rounded-full ${lvl.tone}`} />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-bold text-ink sm:text-base">{lvl.category}</h3>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-500 sm:text-sm">
                    {lvl.desc}
                  </p>
                </div>
                <span className="stat-num shrink-0 text-lg text-ink sm:text-xl">{lvl.range}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Guest Mode Callout & Social */}
      <section className="border-t border-line bg-paper py-12">
        <div className="page-shell space-y-8">
          <div className="clubhouse-card grid gap-6 bg-court p-6 sm:p-8 md:grid-cols-[1.4fr_1fr] md:items-center">
            <div className="min-w-0 space-y-3">
              <p className="eyebrow text-win">Gabung komunitas</p>
              <h2 className="font-heading text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                Siap turun ke lapangan minggu ini?
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-slate-600">
                Daftar gratis dalam 1 menit, lengkapi profil tenismu, dan mulai temukan partner
                sparring di Makassar.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Badge variant="outline" className="gap-1.5 bg-paper">
                  <MapPin className="h-3.5 w-3.5 text-win" /> Makassar
                </Badge>
                <Badge variant="outline" className="gap-1.5 bg-paper">
                  <Flame className="h-3.5 w-3.5 text-win" /> Singles &amp; Doubles
                </Badge>
                <Badge variant="outline" className="gap-1.5 bg-paper">
                  <ShieldCheck className="h-3.5 w-3.5 text-win" /> Terverifikasi
                </Badge>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
              <Link href="/auth/register" className="sm:flex-1 md:flex-none">
                <Button variant="tennis" size="lg" className="w-full gap-2 rounded-full">
                  <UserPlus className="h-4 w-4" />
                  Daftar Gratis
                </Button>
              </Link>
              <Link href="/players" className="sm:flex-1 md:flex-none">
                <Button variant="outline" size="lg" className="w-full rounded-full">
                  Cari Pemain
                </Button>
              </Link>
            </div>
          </div>

          <div className="flex flex-col items-start justify-between gap-4 border-t border-line pt-6 sm:flex-row sm:items-center">
            <div>
              <h2 className="font-heading text-base font-bold text-ink">Ikuti kami</h2>
              <p className="mt-1 text-xs text-slate-600 sm:text-sm">
                Update pertandingan, turnamen, dan komunitas tenis terbaru.
              </p>
            </div>
            <SocialLinks variant="light" />
          </div>
        </div>
      </section>
    </div>
  );
}
