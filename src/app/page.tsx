import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Users,
  Calendar,
  Clock,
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
import { getHomeSchedule } from "@/lib/services/home-schedule-service";

// Beranda dirender per permintaan (bukan statis). Pembacaan jadwalnya sendiri
// di-cache 60 detik oleh home-schedule-service, jadi kunjungan tidak menambah
// putaran database setiap kali.
export const dynamic = "force-dynamic";

// Canonical hanya untuk beranda; halaman lain memakai URL-nya masing-masing.
export const metadata = {
  alternates: { canonical: "/" },
};

// Satu pasangan label–nilai di dalam kartu jadwal. Label selalu terlihat,
// jadi di layar sempit tidak ada angka atau nama lapangan yang berdiri sendiri
// tanpa keterangan.
function InfoField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-bold uppercase tracking-[0.08em] text-slate-500">
        {label}
      </dt>
      <dd className="mt-0.5 flex min-w-0 items-start gap-1.5 text-xs font-semibold leading-snug text-ink">
        {children}
      </dd>
    </div>
  );
}

type ScheduleCard = Awaited<ReturnType<typeof getHomeSchedule>>[number];

function ScheduleRow({ card }: { card: ScheduleCard }) {
  return (
    <article className="grid min-w-0 gap-2.5 p-3 sm:gap-3 sm:p-5">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                card.tone === "closed" ? "bg-slate-100 text-slate-600" : "bg-win-tint text-win"
              }`}
            >
              {card.tag}
            </span>
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              {card.category}
            </span>
          </div>
          <h3 className="mt-1.5 line-clamp-2 text-sm font-bold leading-snug text-ink">
            {card.title}
          </h3>
          {card.host && (
            <p className="mt-0.5 text-[11px] text-slate-500">Host: {card.host}</p>
          )}
        </div>
        <span className="stat-num shrink-0 rounded bg-court px-2 py-1 text-[11px] font-semibold text-ink">
          {card.ratingRange}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg bg-court/60 px-3 py-2 sm:grid-cols-[repeat(4,minmax(0,1fr))] sm:py-2.5">
        <InfoField label="Tanggal">
          <Calendar className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
          <span className="min-w-0 break-words">{card.date}</span>
        </InfoField>
        <InfoField label="Waktu">
          <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
          <span className="min-w-0 break-words">{card.time}</span>
        </InfoField>
        <InfoField label="Lapangan">
          <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
          <span className="min-w-0 break-words">{card.court}</span>
        </InfoField>
        <InfoField label="Pemain">
          <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden />
          <span className="min-w-0 break-words">{card.players}</span>
        </InfoField>
      </dl>

      <Link href={card.href} className="justify-self-start">
        <Button size="sm" variant="outline" className="gap-1.5">
          Lihat Detail Laga
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </Link>
    </article>
  );
}

function ScheduleEmpty() {
  return (
    <div className="flex flex-col items-start gap-2 p-5 text-left">
      <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-500">
        <Swords className="h-4 w-4 text-win" aria-hidden />
        Belum ada jadwal terbuka
      </span>
      <p className="text-xs leading-relaxed text-slate-500">
        Jadwal pertandingan yang dibuat pemain lain akan muncul di sini.
      </p>
      <Link href="/matches/new">
        <Button size="sm" variant="outline" className="mt-1">
          Buat Laga Pertama
        </Button>
      </Link>
    </div>
  );
}

const STEPS = [
  {
    icon: Users,
    title: "Temukan Lawan Seimbang",
    description: "Cocokkan level MPR di Makassar.",
  },
  {
    icon: Calendar,
    title: "Jadwalkan Pertandingan",
    description: "Atur lapangan, waktu, dan format.",
  },
  {
    icon: TrendingUp,
    title: "Verifikasi & Naik MPR",
    description: "Rating otomatis update setelah valid.",
  },
] as const;

export default async function HomePage() {
  const schedule = await getHomeSchedule(3);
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
      <section className="border-b border-line bg-court py-5 md:py-12">
        <div className="page-shell space-y-4 md:space-y-6">
          <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[1fr_360px]">
            {/* Hero Banner */}
            <div className="relative min-w-0 overflow-hidden rounded-xl bg-ink p-5 text-white sm:p-8">
              <div className="pointer-events-none -right-10 -top-10 h-44 w-44 rounded-full border-2 border-ball/25 absolute" />
              <div className="relative space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1">
                  <span className="h-2 w-2 rounded-full bg-ball" />
                  <span className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-ball">
                    Grand Slam Scoreboard • Makassar
                  </span>
                </div>
                <h1 className="max-w-xl font-heading text-2xl font-extrabold leading-[1.08] tracking-tight sm:text-4xl md:text-5xl">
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

            {/* MPR Scoreboard Panel */}
            <div className="min-w-0 rounded-xl border border-line bg-paper p-4 sm:p-5">
              <div className="flex items-start justify-between border-b border-line pb-4">
                <div>
                  <p className="eyebrow">MatchPoin Rating</p>
                  <div className="mt-1 flex items-baseline gap-1.5">
                    <span className="stat-num text-4xl font-bold text-ink">0–4.999</span>
                  </div>
                </div>
                <span className="rounded bg-win-tint px-2.5 py-1 text-xs font-bold text-win">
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
          </div>

          {/*
            Baris kedua: satu kartu jadwal asli (kiri) dan 3 Langkah Bermain
            (kanan). Keduanya hidup di grid yang sama sehingga tepi kiri, tepi
            kanan, tepi atas, dan tepi bawah kotak selalu sejajar.
          */}
          <div className="grid items-stretch gap-4 md:gap-6 lg:grid-cols-[1fr_360px]">
            <div className="flex min-w-0 flex-col">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h2 className="flex items-center gap-2 font-display text-sm font-extrabold uppercase tracking-[0.08em] text-ink">
                  <span className="h-2 w-2 rounded-full bg-win" />
                  Jadwal Pertandingan Terdekat
                </h2>
                <Link href="/matches" className="text-xs font-bold text-ink-2 hover:underline">
                  Buka Semua Laga →
                </Link>
              </div>

              <div className="flex-1 divide-y divide-line overflow-hidden rounded-xl border border-line bg-paper">
                {schedule.length === 0 ? (
                  <ScheduleEmpty />
                ) : (
                  schedule.map((card) => <ScheduleRow key={card.id} card={card} />)
                )}
              </div>
            </div>

            {/* Kartu langkah mengikuti tinggi isinya (self-start) supaya tidak
                menyisakan ruang kosong di dalam kotak saat daftar jadwal lebih
                panjang. Lebar dan tepi atasnya tetap sejajar dengan kartu
                jadwal di sebelahnya. */}
            <div className="flex min-w-0 flex-col self-start">
              {/* Judul sejajar dengan judul kartu jadwal di sebelahnya. */}
              <div className="mb-3 flex items-center justify-between gap-3">
                <h2 className="font-display text-sm font-extrabold uppercase tracking-[0.08em] text-ink">
                  3 Langkah Bermain
                </h2>
              </div>
              <div className="flex flex-col overflow-hidden rounded-xl border border-line bg-paper">
                <div className="divide-y divide-line text-sm">
                  {STEPS.map((step, index) => {
                    const Icon = step.icon;
                    return (
                      <div
                        key={step.title}
                        className="flex items-start gap-3 px-3 py-3 sm:px-5 sm:py-3.5"
                      >
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-2" aria-hidden />
                        <div className="min-w-0">
                          <div className="font-bold text-ink">
                            {index + 1}. {step.title}
                          </div>
                          <p className="text-xs leading-relaxed text-slate-500">
                            {step.description}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {/* Langkah 1 adalah mencari lawan, jadi ajakannya menuju
                    direktori pemain, bukan ke formulir pendaftaran. */}
                <div className="border-t border-line p-4 sm:p-5">
                  <Link href="/players" className="block">
                    <Button variant="tennis" size="sm" className="w-full gap-1.5 font-bold">
                      <UserPlus className="h-4 w-4" aria-hidden />
                      Mulai dari Langkah 1
                    </Button>
                  </Link>
                  <p className="mt-2 text-center text-[11px] leading-relaxed text-slate-500">
                    Cari pemain sesuai level MPR Anda.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* MPR Ladder */}
      <section className="border-b border-line bg-paper py-8 md:py-16">
        <div className="page-shell">
          <div className="mb-5 flex flex-col gap-3 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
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
                className="flex items-center gap-3 border-b border-line px-3 py-3 last:border-b-0 sm:gap-4 sm:px-6 sm:py-4"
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
      <section className="border-b border-line bg-court py-8">
        <div className="page-shell space-y-8">
          <div className="grid gap-5 rounded-xl border border-line bg-paper p-5 sm:p-8 md:grid-cols-[1.4fr_1fr] md:items-center">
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
