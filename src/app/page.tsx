import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
} from "lucide-react";
import { RATING_TIERS } from "@/lib/rating/rating-tier-core.mjs";
import { SocialLinks } from "@/components/layout/social-links";

// Canonical hanya untuk beranda; halaman lain memakai URL-nya masing-masing.
export const metadata = {
  alternates: { canonical: "/" },
};

export default function HomePage() {
  // Kategori, rentang, dan deskripsi diambil dari satu sumber
  // (MPR_CATEGORIES via rating-tier-core) agar sama dengan filter di
  // /players dan /leaderboard. Warna hanya urusan tampilan beranda.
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

  return (
    <div className="flex flex-col">
      {/* Hero: court paper, navy score panel */}
      <section className="border-b border-line bg-court">
        <div className="page-shell grid gap-10 py-12 md:grid-cols-[1.1fr_0.9fr] md:items-center md:py-20">
          <div className="min-w-0 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-paper px-3 py-1">
              <span className="h-2 w-2 rounded-full bg-win" />
              <span className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-ink">
                Komunitas Tenis Makassar &amp; Indonesia
              </span>
            </div>

            <h1 className="max-w-2xl font-heading text-4xl font-extrabold leading-[1.05] tracking-tight text-ink sm:text-5xl md:text-6xl">
              Pantau Rating, Tingkatkan Permainan.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              Temukan lawan seimbang, atur jadwal, dan pantau perkembangan MPR kamu.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <Link href="/register">
                <Button variant="tennis" size="lg" className="gap-2">
                  Daftar Gratis
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href="/players">
                <Button variant="outline" size="lg">
                  Cari Pemain
                </Button>
              </Link>
            </div>

            <dl className="grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6">
              <div>
                <dt className="eyebrow">Skala MPR</dt>
                <dd className="stat-num text-2xl text-ink sm:text-3xl">0–4.999</dd>
              </div>
              <div>
                <dt className="eyebrow">Tingkatan</dt>
                <dd className="stat-num text-2xl text-ink sm:text-3xl">5</dd>
              </div>
              <div>
                <dt className="eyebrow">Peluncuran</dt>
                <dd className="stat-num text-2xl text-ink sm:text-3xl">Makassar</dd>
              </div>
            </dl>
          </div>

          {/* Scoreboard panel */}
          <div className="relative min-w-0 overflow-hidden rounded-xl bg-ink p-5 text-white sm:p-6">
            <div className="flex items-center justify-between gap-3 border-b border-white/15 pb-3">
              <span className="font-display text-xs font-semibold uppercase tracking-[0.18em] text-ball">
                Papan Rating
              </span>
              <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-white/60">
                <span className="h-1.5 w-1.5 rounded-full bg-ball" />
                Live
              </span>
            </div>

            <div className="py-6">
              <p className="eyebrow text-white/50">MatchPoin Rating</p>
              <div className="mt-1 flex items-end gap-2">
                <span className="stat-num text-6xl leading-none text-white">4.999</span>
                <span className="mb-1 font-display text-sm uppercase tracking-widest text-ball">
                  Maks
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-white/60">
                Satu angka untuk mengukur level, mencari lawan, dan menaiki tangga peringkat.
              </p>
            </div>

            <div className="space-y-2 border-t border-white/15 pt-4">
              {ratingLevels.map((lvl) => (
                <div key={lvl.category} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2 text-xs font-semibold text-white/80">
                    <span className={`h-1.5 w-6 shrink-0 rounded-full ${lvl.tone}`} />
                    <span className="truncate">{lvl.category}</span>
                  </span>
                  <span className="stat-num shrink-0 text-sm text-white">{lvl.range}</span>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-lg bg-white/5 px-3 py-2 text-[11px] leading-relaxed text-white/60">
              <ShieldCheck className="mr-1.5 inline h-3.5 w-3.5 text-ball" />
              Rating terbuka, terverifikasi, dan bergerak dari hasil pertandingan valid.
            </div>
          </div>
        </div>
      </section>

      {/* 3 Core Pillars */}
      <section className="border-b border-line bg-paper py-14 md:py-20">
        <div className="page-shell">
          <div className="mb-10 max-w-2xl">
            <p className="eyebrow">Cara kerja</p>
            <h2 className="mt-1 font-heading text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              Bagaimana MATCHPOIN Bekerja?
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Tiga pilar utama untuk pengalaman bermain tenis yang lebih aktif dan kompetitif.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Card className="bg-court/60">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-ink text-ball">
                    <Users className="h-5 w-5" />
                  </div>
                  <span className="stat-num text-3xl text-slate-300">01</span>
                </div>
                <CardTitle className="pt-3 text-lg">Temukan Lawan Seimbang</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-slate-600">
                  Cocokkan level MPR-mu dengan pemain lain di sekitar Makassar.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-court/60">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-ink text-ball">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <span className="stat-num text-3xl text-slate-300">02</span>
                </div>
                <CardTitle className="pt-3 text-lg">Jadwalkan Pertandingan</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-slate-600">
                  Atur waktu, lokasi, dan format permainan dalam satu alur.
                </p>
              </CardContent>
            </Card>

            <Card className="bg-court/60">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between">
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-ink text-ball">
                    <TrendingUp className="h-5 w-5" />
                  </div>
                  <span className="stat-num text-3xl text-slate-300">03</span>
                </div>
                <CardTitle className="pt-3 text-lg">Pantau Rating MPR</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-sm leading-relaxed text-slate-600">
                  Lihat pergerakan rating setelah setiap hasil pertandingan terverifikasi.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* MPR ladder */}
      <section className="border-b border-line bg-court py-14 md:py-20">
        <div className="page-shell">
          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow">Tangga MPR</p>
              <h2 className="mt-1 font-heading text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Lima Tingkatan Rating
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-600">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-win" />
              Rating awal dari penilaian diri sendiri.
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-line bg-paper">
            {ratingLevels.map((lvl) => (
              <div
                key={lvl.category}
                className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-b-0 sm:px-6"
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

          <div className="mt-6 flex flex-col gap-3 rounded-xl border border-line bg-paper p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-slate-600 sm:text-sm">
              Rating awal pemain baru berdasarkan penilaian diri sendiri. Setelah itu MPR
              bergerak dari hasil kalibrasi 3x pertandingan yang valid.
            </p>
            <Link href="/register">
              <Button variant="outline" size="sm" className="whitespace-nowrap">
                Daftar Gratis
              </Button>
            </Link>
          </div>
        </div>
      </section>

      {/* Guest Mode Callout */}
      <section className="border-b border-line bg-paper py-12">
        <div className="page-shell">
          <div className="grid gap-6 rounded-xl border border-line bg-court p-6 sm:p-8 md:grid-cols-[1.4fr_1fr] md:items-center">
            <div className="min-w-0 space-y-3">
              <p className="eyebrow">Gabung komunitas</p>
              <h2 className="font-heading text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Siap bermain?
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-slate-600">
                Pantau rating MPR-mu, temukan lawan seimbang, dan tingkatkan permainanmu.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Badge variant="outline" className="gap-1.5">
                  <MapPin className="h-3.5 w-3.5" /> Makassar
                </Badge>
                <Badge variant="outline" className="gap-1.5">
                  <Flame className="h-3.5 w-3.5" /> Singles &amp; Doubles
                </Badge>
                <Badge variant="outline" className="gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" /> Terverifikasi
                </Badge>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row md:flex-col">
              <Link href="/register" className="sm:flex-1 md:flex-none">
                <Button variant="tennis" size="lg" className="w-full gap-2">
                  <UserPlus className="h-4 w-4" />
                  Daftar Gratis
                </Button>
              </Link>
              <Link href="/players" className="sm:flex-1 md:flex-none">
                <Button variant="outline" size="lg" className="w-full">
                  Cari Pemain
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Social media */}
      <section className="border-b border-line bg-paper py-8">
        <div className="page-shell flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-heading text-base font-bold text-ink">Ikuti kami</h2>
            <p className="mt-1 text-xs text-slate-600 sm:text-sm">
              Update pertandingan, turnamen, dan komunitas tenis terbaru.
            </p>
          </div>
          <SocialLinks variant="light" />
        </div>
      </section>

      {/* Prominent CTA */}
      <section className="bg-ink py-14 text-white md:py-20">
        <div className="page-shell grid gap-8 md:grid-cols-[1.3fr_1fr] md:items-center">
          <div className="min-w-0 space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/20 px-3 py-1">
              <Flame className="h-3.5 w-3.5 text-ball" />
              <span className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-ball">
                Promosi Peluncuran
              </span>
            </div>
            <h2 className="font-heading text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl md:text-5xl">
              DAFTAR SEKARANG GRATIS
            </h2>
            <p className="max-w-xl text-base leading-relaxed text-white/70 md:text-lg">
              Buat akun gratis dan mulai temukan teman bermain tenis.
            </p>
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-xs text-white/60">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-ball" />
                Tidak ada biaya pendaftaran
              </span>
              <span className="flex items-center gap-1.5">
                <Users className="h-4 w-4 text-ball" />
                Matchmaking seimbang
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <Link href="/auth/register">
              <Button variant="tennis" size="lg" className="w-full justify-center gap-2 text-base">
                <UserPlus className="h-5 w-5" />
                DAFTAR SEKARANG GRATIS
              </Button>
            </Link>
            <Link href="/players">
              <Button
                variant="outline"
                size="lg"
                className="w-full justify-center gap-2 border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white"
              >
                <Users className="h-5 w-5" />
                Cari Pemain
              </Button>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
