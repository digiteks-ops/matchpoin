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

  return (
    <div className="flex flex-col">
      {/* Top Scoreboard Ticker */}
      <div className="border-b-2 border-ball bg-ink text-white">
        <div className="page-shell flex items-center gap-6 overflow-x-auto py-2 text-xs whitespace-nowrap">
          <span className="rounded bg-ball px-2 py-0.5 font-display text-[11px] font-extrabold uppercase tracking-wider text-ink">
            Makassar Circuit
          </span>
          <span className="text-slate-300">
            <strong className="text-white">Grand Slam Scoreboard</strong> • Sistem Rating MPR 0–4.999
          </span>
          <span className="text-slate-300">
            Singles &amp; Doubles • <span className="font-bold text-ball">Verifikasi 24 Jam</span>
          </span>
          <span className="text-slate-300">
            Peluncuran: <strong className="text-white">Makassar</strong>
          </span>
        </div>
      </div>

      {/* Main 2-Column Scoreboard Grid */}
      <section className="border-b border-line bg-court py-8 md:py-12">
        <div className="page-shell grid items-start gap-6 lg:grid-cols-[1fr_360px]">
          {/* Left Column: Hero Banner + Scoreboard Table */}
          <div className="min-w-0 space-y-6">
            <div className="relative overflow-hidden rounded-xl bg-ink p-6 text-white sm:p-8">
              <div className="pointer-events-none -right-10 -top-10 h-44 w-44 rounded-full border-2 border-ball/25 absolute" />
              <div className="relative space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1">
                  <span className="h-2 w-2 rounded-full bg-ball" />
                  <span className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-ball">
                    Grand Slam Scoreboard • Makassar
                  </span>
                </div>
                <h1 className="max-w-xl font-heading text-3xl font-extrabold leading-[1.08] tracking-tight sm:text-4xl md:text-5xl">
                  Pantau Rating, Tingkatkan Permainan.
                </h1>
                <p className="max-w-xl text-sm leading-relaxed text-slate-300 sm:text-base">
                  Atur jadwal main di Makassar, verifikasi skor dalam 24 jam, dan naikkan rating
                  MPR resmimu di papan peringkat komunitas.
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
                      className="border-white/25 bg-transparent text-white hover:bg-white/10 hover:text-white"
                    >
                      Cari Pemain
                    </Button>
                  </Link>
                </div>
              </div>
            </div>

            {/* Scoreboard Match Preview Table */}
            <div>
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 font-display text-sm font-extrabold uppercase tracking-[0.08em] text-ink">
                  <span className="h-2 w-2 rounded-full bg-win" />
                  Format Papan Skor &amp; Jadwal
                </h2>
                <Link href="/matches" className="text-xs font-bold text-ink-2 hover:underline">
                  Buka Semua Laga →
                </Link>
              </div>

              <div className="overflow-hidden rounded-xl border border-line bg-paper">
                <div className="grid grid-cols-1 items-center gap-3 border-b border-line px-5 py-4 sm:grid-cols-[110px_1fr_auto]">
                  <div className="text-xs text-slate-500">
                    <span className="inline-block rounded-full bg-[#E7F6EE] px-2.5 py-0.5 text-[11px] font-bold uppercase text-win">
                      Open 1/2
                    </span>
                    <div className="mt-1.5 font-bold text-ink">Singles</div>
                    <div>Lap. Karebosi</div>
                  </div>
                  <div className="space-y-1 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-ink">
                      <span>Host Terdaftar</span>
                      <span className="stat-num rounded bg-court px-1.5 py-0.5 text-xs text-slate-600">
                        MPR 1340
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Menunggu penantang seimbang (MPR 1200–1450)
                    </div>
                  </div>
                  <Link href="/matches">
                    <Button size="sm">Lihat Laga</Button>
                  </Link>
                </div>

                <div className="grid grid-cols-1 items-center gap-3 border-b border-line px-5 py-4 sm:grid-cols-[110px_1fr_auto]">
                  <div className="text-xs text-slate-500">
                    <span className="inline-block rounded-full bg-[#EEF3FD] px-2.5 py-0.5 text-[11px] font-bold uppercase text-ink-2">
                      Doubles
                    </span>
                    <div className="mt-1.5 font-bold text-ink">2v2 Match</div>
                    <div>CPI Court</div>
                  </div>
                  <div className="space-y-1 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-ink">
                      <span>Komunitas Makassar</span>
                      <span className="stat-num rounded bg-court px-1.5 py-0.5 text-xs text-slate-600">
                        Avg 1290
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      Format ganda dengan perhitungan rating tim otomatis
                    </div>
                  </div>
                  <Link href="/communities">
                    <Button variant="outline" size="sm">
                      Liga
                    </Button>
                  </Link>
                </div>

                <div className="grid grid-cols-1 items-center gap-3 px-5 py-4 sm:grid-cols-[110px_1fr_auto]">
                  <div className="text-xs text-slate-500">
                    <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-bold uppercase text-slate-600">
                      Verified
                    </span>
                    <div className="mt-1.5 font-bold text-ink">Skor Resmi</div>
                    <div>24h Confirm</div>
                  </div>
                  <div className="space-y-1.5 text-sm">
                    <div className="flex items-center justify-between gap-4 font-semibold text-ink">
                      <span>Pemenang (+18 MPR)</span>
                      <div className="stat-num flex gap-1.5 text-sm">
                        <span className="w-6 rounded bg-ink py-0.5 text-center text-ball">6</span>
                        <span className="w-6 rounded bg-ink py-0.5 text-center text-ball">6</span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-4 text-slate-500">
                      <span>Lawan (-18 MPR)</span>
                      <div className="stat-num flex gap-1.5 text-sm">
                        <span className="w-6 rounded bg-court py-0.5 text-center">4</span>
                        <span className="w-6 rounded bg-court py-0.5 text-center">2</span>
                      </div>
                    </div>
                  </div>
                  <Link href="/leaderboard">
                    <Button variant="outline" size="sm">
                      Ranking
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          </div>

          {/* Right Sidebar: MPR Scoreboard Panel + Cara Kerja */}
          <aside className="space-y-5">
            <div className="rounded-xl border border-line bg-paper p-5">
              <div className="flex items-start justify-between border-b border-line pb-4">
                <div>
                  <p className="eyebrow">MatchPoin Rating</p>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="stat-num text-4xl font-bold text-ink">0–4.999</span>
                  </div>
                </div>
                <span className="rounded bg-[#E7F6EE] px-2.5 py-1 text-xs font-bold text-win">
                  5 Divisi
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                {ratingLevels.map((lvl) => (
                  <div key={lvl.category} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex min-w-0 items-center gap-2 font-semibold text-ink">
                      <span className={`h-2 w-4 shrink-0 rounded-full ${lvl.tone}`} />
                      <span className="truncate">{lvl.category}</span>
                    </span>
                    <span className="stat-num shrink-0 text-sm text-ink">{lvl.range}</span>
                  </div>
                ))}
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-line pt-4 text-center">
                <div>
                  <strong className="stat-num block text-lg text-ink">3x</strong>
                  <span className="text-[11px] uppercase text-slate-500">Kalibrasi</span>
                </div>
                <div>
                  <strong className="stat-num block text-lg text-ink">24j</strong>
                  <span className="text-[11px] uppercase text-slate-500">Konfirmasi</span>
                </div>
                <div>
                  <strong className="stat-num block text-lg text-win">MPR</strong>
                  <span className="text-[11px] uppercase text-slate-500">Elo Valid</span>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-line bg-paper">
              <div className="border-b border-line px-5 py-3.5">
                <h3 className="font-display text-xs font-extrabold uppercase tracking-[0.08em] text-ink">
                  3 Langkah Bermain
                </h3>
              </div>
              <div className="divide-y divide-line text-sm">
                <div className="flex items-start gap-3 px-5 py-3.5">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-ink-2" />
                  <div>
                    <div className="font-bold text-ink">1. Temukan Lawan Seimbang</div>
                    <p className="text-xs text-slate-500">Cocokkan level MPR di Makassar.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 px-5 py-3.5">
                  <Calendar className="mt-0.5 h-4 w-4 shrink-0 text-ink-2" />
                  <div>
                    <div className="font-bold text-ink">2. Jadwalkan Pertandingan</div>
                    <p className="text-xs text-slate-500">Atur lapangan, waktu, dan format.</p>
                  </div>
                </div>
                <div className="flex items-start gap-3 px-5 py-3.5">
                  <TrendingUp className="mt-0.5 h-4 w-4 shrink-0 text-win" />
                  <div>
                    <div className="font-bold text-ink">3. Verifikasi &amp; Naik MPR</div>
                    <p className="text-xs text-slate-500">Rating otomatis update setelah valid.</p>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </section>

      {/* MPR Ladder */}
      <section className="border-b border-line bg-paper py-12 md:py-16">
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
        </div>
      </section>

      {/* Guest Callout & Social */}
      <section className="border-b border-line bg-court py-12">
        <div className="page-shell space-y-8">
          <div className="grid gap-6 rounded-xl border border-line bg-paper p-6 sm:p-8 md:grid-cols-[1.4fr_1fr] md:items-center">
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
              <Link href="/auth/register" className="sm:flex-1 md:flex-none">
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

          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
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
