import React from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Calendar, CheckCircle2, Crown, MapPin, ShieldCheck, Swords, Trophy, Users } from "lucide-react";
import { formatIndonesianDate } from "@/lib/utils";
import {
  LEAGUE_CATEGORIES,
  LEAGUE_END_DATE,
  LEAGUE_MAIN_EVENT_END,
  LEAGUE_MAIN_EVENT_SLOTS,
  LEAGUE_MAIN_EVENT_START,
  LEAGUE_START_DATE,
} from "@/lib/tournaments/league";

export const metadata = {
  title: "Main Event Turnamen Tennis Season 1 Makassar — MATCHPOIN",
  description:
    "Main Event Turnamen Tennis Season 1 Makassar: peserta lolos dari klasemen global tiap kategori.",
};

const dateLabel = (value: string) =>
  formatIndonesianDate(value, { day: "numeric", month: "long", year: "numeric" });

const dayLabel = (value: string) => formatIndonesianDate(value, { day: "numeric" });

const HERO_BADGES = [
  { icon: Users, label: `${LEAGUE_MAIN_EVENT_SLOTS} Slot per Kategori` },
  { icon: Trophy, label: "Klasemen Global" },
  { icon: Crown, label: "Peringkat MPR" },
];

const ROADMAP = [
  {
    icon: Swords,
    title: "Bertanding",
    body: "Mainkan pertandingan bersama komunitas.",
  },
  {
    icon: ShieldCheck,
    title: "Hasil Terkonfirmasi",
    body: "Hasil valid masuk klasemen.",
  },
  {
    icon: Crown,
    title: "Lolos Main Event",
    body: `${LEAGUE_MAIN_EVENT_SLOTS} pemain/tim terpilih per kategori.`,
  },
];

const TERMS = [
  `Periode klasemen: ${dateLabel(LEAGUE_START_DATE)} – ${dateLabel(LEAGUE_END_DATE)}.`,
  "Semua pertandingan terkonfirmasi dihitung.",
  "Peringkat berdasarkan MPR.",
  "Pemain eks PORDA, PORPROV, atau PON tidak diperbolehkan.",
  `Main Event berlangsung ${dateLabel(LEAGUE_MAIN_EVENT_START)} – ${dateLabel(LEAGUE_MAIN_EVENT_END)}.`,
];

export default function TournamentsPage() {
  return (
    <div className="flex-1 bg-court py-10 md:py-16">
      <div className="page-shell space-y-12 md:space-y-16">
        <section className="overflow-hidden rounded-2xl border border-ink/10 bg-ink p-6 text-white sm:p-10">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-4">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-matchpoin-tennis">
                <Trophy className="h-3.5 w-3.5" />
                Road to Main Event
              </span>
              <div>
                <h1 className="font-heading text-3xl font-extrabold uppercase leading-tight tracking-tight sm:text-4xl">
                  Main Event
                </h1>
                <p className="mt-2 font-heading text-lg font-bold uppercase tracking-wide text-matchpoin-tennis sm:text-xl">
                  Turnamen Tennis Komunitas · Season 1 – Makassar
                </p>
                <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:whitespace-nowrap">
                  Pertandingan terkonfirmasi dihitung dalam klasemen global dan MatchPoin Rating (MPR).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {HERO_BADGES.map((badge) => {
                  const Icon = badge.icon;
                  return (
                    <span
                      key={badge.label}
                      className="inline-flex items-center gap-1.5 rounded-full bg-matchpoin-tennis/90 px-3 py-1.5 text-xs font-bold text-matchpoin-navy"
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {badge.label}
                    </span>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <Link href="/tournament/daftar">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-white/30 bg-white/10 text-xs font-bold text-white hover:bg-white/20 hover:text-white"
                  >
                    Seleksi Klasemen
                  </Button>
                </Link>
                <Link href="/leaderboard">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-white/30 bg-white/10 text-xs font-bold text-white hover:bg-white/20 hover:text-white"
                  >
                    Lihat Peringkat MPR
                  </Button>
                </Link>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:min-w-[380px]">
              <div className="rounded-xl bg-white/10 p-4">
                <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  <Calendar className="h-3.5 w-3.5" /> Periode Klasemen
                </p>
                <p className="mt-2 text-sm font-bold">{dateLabel(LEAGUE_START_DATE)}</p>
                <p className="text-xs text-slate-300">s.d. {dateLabel(LEAGUE_END_DATE)}</p>
              </div>
              <div className="rounded-xl bg-gradient-to-br from-[#A6FF00] to-[#84CC00] p-4 text-ink">
                <p className="flex items-center gap-2 whitespace-nowrap text-[11px] font-bold uppercase tracking-wider">
                  <Trophy className="h-3.5 w-3.5" /> Main Event: (estimasi)
                </p>
                <p className="mt-2 whitespace-nowrap text-sm font-bold">
                  {dayLabel(LEAGUE_MAIN_EVENT_START)}–{dateLabel(LEAGUE_MAIN_EVENT_END)}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-5">
          <h2 className="font-heading text-lg font-bold text-slate-900">Road to Main Event</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {ROADMAP.map((step, index) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className="relative rounded-xl border border-line bg-paper p-5"
                >
                  <span className="absolute right-4 top-4 text-3xl font-black text-slate-100">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-matchpoin-navy/5 text-matchpoin-navy">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-heading text-sm font-bold text-slate-900">{step.title}</h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{step.body}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="space-y-5">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-matchpoin-navy" />
            <h2 className="font-heading text-lg font-bold text-slate-900">Kategori Main Event</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {LEAGUE_CATEGORIES.map((category) => (
              <div key={category.id} className="rounded-xl border border-line bg-paper p-5">
                <h3 className="font-heading text-base font-bold text-slate-900">
                  {category.label}
                </h3>
                <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-600">
                  <MapPin className="h-3.5 w-3.5 text-slate-400" />
                  {category.shortLabel}
                </p>
              </div>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-slate-500">
            Setiap kategori menyediakan {LEAGUE_MAIN_EVENT_SLOTS} slot pemain/tim, terdiri dari
            Beginner dan Intermediate.
          </p>
        </section>

        <section className="rounded-xl border border-line bg-paper p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <h2 className="font-heading text-base font-bold text-slate-900">
              Ketentuan Turnamen
            </h2>
          </div>
          <ul className="mt-3 list-inside list-disc space-y-2 text-xs leading-relaxed text-slate-600">
            {TERMS.map((term) => (
              <li key={term}>{term}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}