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
  Swords,
} from "lucide-react";
import { RATING_TIERS } from "@/lib/rating/rating-tier-core.mjs";
import { SocialLinks } from "@/components/layout/social-links";

// Canonical hanya untuk beranda; halaman lain memakai URL-nya masing-masing.
export const metadata = {
  alternates: { canonical: "/" },
};

export default function HomePage() {
  const ratingLevelTone: Record<string, string> = {
    novice: "bg-sky-400",
    beginner: "bg-blue-400",
    intermediate: "bg-win",
    "upper-intermediate": "bg-amber-400",
    advanced: "bg-rose-400",
  };
  const ratingLevels = RATING_TIERS.map((tier) => ({
    category: tier.label,
    range: tier.rangeLabel ?? `${tier.min} – ${tier.max}`,
    desc: tier.description,
    tone: ratingLevelTone[tier.level] ?? ratingLevelTone.beginner,
  }));

  return (
    <div className="flex flex-col">
      {/* Night Session Arena — Bento Hero */}
      <section className="border-b border-line py-10 md:py-16">
        <div className="page-shell grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left Hero Bento Tile */}
          <div className="arena-tile relative flex flex-col justify-between overflow-hidden p-6 sm:p-8 lg:col-span-7">
            <div className="pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-ball/10 blur-3xl" />
            <div className="space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full border border-ball/30 bg-ball/10 px-3.5 py-1">
                <span className="h-2 w-2 rounded-full bg-ball shadow-[0_0_10px_#B8FF00]" />
                <span className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-ball">
                  Night Session Arena • Makassar
                </span>
              </div>

              <h1 className="max-w-xl font-heading text-4xl font-extrabold leading-[1.05] tracking-tight text-white sm:text-5xl">
                Pantau Rating, Kuasai Arena.
              </h1>

              <p className="max-w-lg text-base leading-relaxed text-slate-300 sm:text-lg">
                Temukan lawan seimbang, terima tantangan open match, dan naikkan peringkat{" "}
                <span className="font-semibold text-white">MPR</span> resmimu di lapangan.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link href="/register">
                  <Button variant="tennis" size="lg" className="gap-2">
                    Daftar Gratis
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link href="/players">
                  <Button
                    variant="outline"
                    size="lg"
                    className="border-white/15 bg-[#13213B] text-white hover:bg-[#1b2e52]"
                  >
                    Cari Pemain
                  </Button>
                </Link>
              </div>
            </div>

            <dl className="mt-8 grid grid-cols-3 gap-4 border-t border-line pt-6">
              <div>
                <dt className="eyebrow">Skala MPR</dt>
                <dd className="stat-num mt-1 text-2xl text-white sm:text-3xl">0–4.999</dd>
              </div>
              <div>
                <dt className="eyebrow">Divisi</dt>
                <dd className="stat-num mt-1 text-2xl text-ball sm:text-3xl">5 Tier</dd>
              </div>
              <div>
                <dt className="eyebrow">Kota</dt>
                <dd className="stat-num mt-1 text-2xl text-ink-2 sm:text-3xl">Makassar</dd>
              </div>
            </dl>
          </div>

          {/* Right Bento Tile: Power MPR Card */}
          <div
            className="relative flex flex-col justify-between overflow-hidden rounded-2xl border border-ball/30 p-6 text-white sm:p-7 lg:col-span-5"
            style={{
              background: "linear-gradient(135deg, #122446 0%, #0B1528 100%)",
            }}
          >
            <div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-ball/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-ball">
                  <span className="h-1.5 w-1.5 rounded-full bg-ball" />
                  Papan Rating Live
                </span>
                <span className="font-display text-xs font-semibold uppercase tracking-[0.16em] text-ink-2">
                  Elo Verified
                </span>
              </div>

              <div className="mt-5">
                <p className="eyebrow text-slate-400">MatchPoin Rating</p>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="stat-num text-5xl font-bold leading-none text-white sm:text-6xl">
                    4.999
                  </span>
                  <span className="font-display text-sm font-bold uppercase tracking-widest text-ball">
                    MPR Maks
                  </span>
                </div>
                <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full w-[74%] rounded-full"
                    style={{
                      background: "linear-gradient(90deg, #38BDF8, #B8FF00)",
                    }}
                  />
                </div>
              </div>
            </div>

            <div className="mt-5 space-y-2.5 border-t border-white/10 pt-4">
              {ratingLevels.map((lvl) => (
                <div key={lvl.category} className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2.5 text-xs font-semibold text-slate-200">
                    <span className={`h-1.5 w-6 shrink-0 rounded-full ${lvl.tone}`} />
                    <span className="truncate">{lvl.category}</span>
                  </span>
                  <span className="stat-num shrink-0 text-sm text-white">{lvl.range}</span>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-300">
              <ShieldCheck className="mr-1.5 inline h-3.5 w-3.5 text-ball" />
              Rating terbuka, terverifikasi, dan bergerak dari hasil pertandingan valid.
            </div>
          </div>
        </div>
      </section>

      {/* Bento Row 2: Arena Match Preview + 3 Core Pillars */}
      <section className="border-b border-line py-12 md:py-16">
        <div className="page-shell grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Cara Kerja 3 Pillars */}
          <div className="arena-tile p-6 sm:p-7 lg:col-span-7">
            <div className="mb-6 flex items-center justify-between gap-4">
              <div>
                <p className="eyebrow text-ink-2">Alur Arena</p>
                <h2 className="mt-1 font-heading text-2xl font-bold tracking-tight text-white">
                  Bagaimana MATCHPOIN Bekerja?
                </h2>
              </div>
              <Swords className="h-5 w-5 text-ball" />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-line bg-[#13213B]/75 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-ball/15 text-ball">
                    <Users className="h-5 w-5" />
                  </div>
                  <span className="stat-num text-2xl text-slate-500">01</span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-white">Temukan Lawan Seimbang</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Cocokkan level MPR-mu dengan pemain lain di sekitar Makassar.
                </p>
              </div>

              <div className="rounded-xl border border-line bg-[#13213B]/75 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-ink-2/15 text-ink-2">
                    <Calendar className="h-5 w-5" />
                  </div>
                  <span className="stat-num text-2xl text-slate-500">02</span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-white">Jadwalkan Match</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Atur waktu, lapangan, dan format Singles atau Doubles dalam satu alur.
                </p>
              </div>

              <div className="rounded-xl border border-line bg-[#13213B]/75 p-4">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-win/15 text-win">
                    <TrendingUp className="h-5 w-5" />
                  </div>
                  <span className="stat-num text-2xl text-slate-500">03</span>
                </div>
                <h3 className="mt-3 text-sm font-bold text-white">Pantau Rating MPR</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  Lihat pergerakan rating setelah setiap hasil pertandingan terverifikasi.
                </p>
              </div>
            </div>
          </div>

          {/* VS Match Preview Tile */}
          <div
            className="arena-tile flex flex-col justify-between p-6 sm:p-7 lg:col-span-5"
            style={{
              background: "linear-gradient(160deg, rgba(56, 189, 248, 0.12), rgba(13, 23, 42, 0.92))",
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-2">
                Simulasi Pertandingan
              </span>
              <span className="text-xs font-semibold text-slate-400">Lap. Karebosi A</span>
            </div>

            <div className="my-5 grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-xl border border-line bg-[#13213B] p-4">
              <div>
                <div className="text-sm font-bold text-white">Pemain A</div>
                <div className="stat-num text-xs text-slate-400">MPR 1.342</div>
              </div>
              <span className="rounded-lg bg-ball/15 px-2.5 py-1 font-display text-xs font-bold text-ball">
                VS
              </span>
              <div className="text-right">
                <div className="text-sm font-bold text-white">Pemain B</div>
                <div className="stat-num text-xs text-slate-400">MPR 1.380</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs text-slate-300">
              <span>
                Prediksi: Menang <strong className="text-ball">+21</strong> / Kalah -15
              </span>
              <Link
                href="/matches"
                className="font-semibold text-ink-2 hover:underline"
              >
                Lihat Laga →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* MPR Ladder */}
      <section className="border-b border-line py-12 md:py-16">
        <div className="page-shell">
          <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="eyebrow text-ink-2">Tangga MPR</p>
              <h2 className="mt-1 font-heading text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Lima Tingkatan Divisi
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-ball" />
              Rating awal dari penilaian diri sendiri.
            </div>
          </div>

          <div className="arena-tile overflow-hidden">
            {ratingLevels.map((lvl) => (
              <div
                key={lvl.category}
                className="flex items-center gap-4 border-b border-line px-4 py-4 last:border-b-0 sm:px-6"
              >
                <span className={`h-8 w-1.5 shrink-0 rounded-full ${lvl.tone}`} />
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-sm font-bold text-white sm:text-base">
                    {lvl.category}
                  </h3>
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-400 sm:text-sm">
                    {lvl.desc}
                  </p>
                </div>
                <span className="stat-num shrink-0 text-lg text-ball sm:text-xl">{lvl.range}</span>
              </div>
            ))}
          </div>

          <div className="arena-tile mt-5 flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-slate-300 sm:text-sm">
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
      <section className="border-b border-line py-12">
        <div className="page-shell">
          <div className="arena-tile grid gap-6 p-6 sm:p-8 md:grid-cols-[1.4fr_1fr] md:items-center">
            <div className="min-w-0 space-y-3">
              <p className="eyebrow text-ink-2">Gabung komunitas</p>
              <h2 className="font-heading text-2xl font-bold tracking-tight text-white sm:text-3xl">
                Siap bermain?
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-slate-300">
                Pantau rating MPR-mu, temukan lawan seimbang, dan tingkatkan permainanmu.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Badge variant="outline" className="gap-1.5 border-white/15 text-slate-200">
                  <MapPin className="h-3.5 w-3.5 text-ball" /> Makassar
                </Badge>
                <Badge variant="outline" className="gap-1.5 border-white/15 text-slate-200">
                  <Flame className="h-3.5 w-3.5 text-ball" /> Singles &amp; Doubles
                </Badge>
                <Badge variant="outline" className="gap-1.5 border-white/15 text-slate-200">
                  <ShieldCheck className="h-3.5 w-3.5 text-ball" /> Terverifikasi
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
      <section className="border-b border-line py-8">
        <div className="page-shell flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="font-heading text-base font-bold text-white">Ikuti kami</h2>
            <p className="mt-1 text-xs text-slate-400 sm:text-sm">
              Update pertandingan, turnamen, dan komunitas tenis terbaru.
            </p>
          </div>
          <SocialLinks variant="dark" />
        </div>
      </section>

      {/* Prominent CTA */}
      <section className="py-14 text-white md:py-20">
        <div className="page-shell">
          <div
            className="grid gap-8 rounded-2xl border border-ball/30 p-7 sm:p-10 md:grid-cols-[1.3fr_1fr] md:items-center"
            style={{
              background: "linear-gradient(135deg, #122446 0%, #091326 100%)",
            }}
          >
            <div className="min-w-0 space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-ball/30 bg-ball/10 px-3 py-1">
                <Flame className="h-3.5 w-3.5 text-ball" />
                <span className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-ball">
                  Promosi Peluncuran
                </span>
              </div>
              <h2 className="font-heading text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl md:text-5xl">
                DAFTAR SEKARANG GRATIS
              </h2>
              <p className="max-w-xl text-base leading-relaxed text-slate-300 md:text-lg">
                Buat akun gratis dan mulai temukan teman bermain tenis.
              </p>
              <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-xs text-slate-300">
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

            <div className="flex flex-col gap-2.5">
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
        </div>
      </section>
    </div>
  );
}
