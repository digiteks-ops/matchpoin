import React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Calendar,
  CheckCircle2,
  Crown,
  Flag,
  MapPin,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
} from "lucide-react";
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
    "Main Event Turnamen Tennis Season 1 Makassar: peserta lolos dari Liga Komunitas tiap komunitas.",
};

const dateLabel = (value: string) =>
  formatIndonesianDate(value, { day: "numeric", month: "long", year: "numeric" });

const ROADMAP = [
  {
    icon: Swords,
    title: "Main di Liga Komunitas",
    body: "Bergabung dengan komunitas lalu bertanding. Setiap pertandingan sah dicatat Host Komunitas dan masuk Liga Komunitas.",
  },
  {
    icon: ShieldCheck,
    title: "Hasil dikonfirmasi",
    body: "Hanya hasil yang sudah dikonfirmasi yang masuk Liga Komunitas. Hasil pending tidak dihitung.",
  },
  {
    icon: Crown,
    title: "Lolos ke Main Event",
    body: `${LEAGUE_MAIN_EVENT_SLOTS} besar Beginner & ${LEAGUE_MAIN_EVENT_SLOTS} besar Intermediate setiap kategori berhak tampil di Main Event.`,
  },
];

export default function TournamentsPage() {
  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="container mx-auto max-w-6xl space-y-8 px-4 sm:px-6">
        <section className="overflow-hidden rounded-3xl border border-matchpoin-navy/10 bg-gradient-to-br from-matchpoin-navy via-matchpoin-navy to-slate-900 p-6 text-white shadow-xl sm:p-9">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-4">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-matchpoin-tennis">
                <Trophy className="h-3.5 w-3.5" />
                ROAD to Main Event
              </span>
              <div>
                <h1 className="font-heading text-3xl font-extrabold uppercase leading-tight tracking-tight sm:text-4xl">
                  Main Event
                </h1>
                <p className="mt-1 font-heading text-xl font-bold uppercase tracking-wide text-matchpoin-tennis sm:text-2xl">
                  Turnamen Tennis Komunitas · Season 1 - Makassar
                </p>
                <p className="mt-3 max-w-xl text-sm leading-relaxed text-slate-300">
                  Main Event adalah puncak kompetisi. Setiap komunitas punya liganya
                  sendiri, dan peserta Main Event lolos dari Liga Komunitas masing-masing.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-xl bg-matchpoin-tennis/90 px-3 py-2 text-xs font-bold text-matchpoin-navy">
                  <Crown className="h-4 w-4" />
                  {LEAGUE_MAIN_EVENT_SLOTS} besar Beginner & {LEAGUE_MAIN_EVENT_SLOTS} besar
                  Intermediate setiap kategori
                </span>
                <Link href="/tournament/daftar">
                  <Button
                    variant="tennis"
                    size="sm"
                    className="text-xs font-bold text-matchpoin-navy"
                  >
                    Daftar Turnamen
                  </Button>
                </Link>
                <Link href="/communities">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-white/30 bg-white/10 text-xs font-bold text-white hover:bg-white/20 hover:text-white"
                  >
                    Jelajahi Liga Komunitas
                  </Button>
                </Link>
                <Link href="/leaderboard">
                  <Button
                    variant="outline"
                    size="sm"
                    className="border-white/30 bg-white/10 text-xs font-bold text-white hover:bg-white/20 hover:text-white"
                  >
                    Lihat Kualifikasi Main Event
                  </Button>
                </Link>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:min-w-[420px]">
              <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
                <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  <Calendar className="h-3.5 w-3.5" /> Liga Komunitas
                </p>
                <p className="mt-2 text-sm font-bold">{dateLabel(LEAGUE_START_DATE)}</p>
                <p className="text-xs text-slate-300">s.d. {dateLabel(LEAGUE_END_DATE)}</p>
              </div>
              <div className="rounded-2xl bg-matchpoin-tennis/90 p-4 text-matchpoin-navy">
                <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider">
                  <Trophy className="h-3.5 w-3.5" /> Main Event
                </p>
                <p className="mt-2 text-sm font-bold">Akan diumumkan nanti</p>
                <p className="text-xs">
                  Estimasi {dateLabel(LEAGUE_MAIN_EVENT_START)} – {dateLabel(LEAGUE_MAIN_EVENT_END)}
                </p>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Flag className="h-5 w-5 text-matchpoin-navy" />
            <h2 className="font-heading text-lg font-bold text-slate-900">Road to Main Event</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {ROADMAP.map((step, index) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className="relative rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
                >
                  <span className="absolute right-4 top-4 text-3xl font-black text-slate-100">
                    {index + 1}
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

        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-matchpoin-navy" />
            <h2 className="font-heading text-lg font-bold text-slate-900">Kategori Main Event</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {LEAGUE_CATEGORIES.map((category) => (
              <div
                key={category.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-heading text-base font-bold text-slate-900">
                      {category.label}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">{category.shortLabel}</p>
                  </div>
                  <Badge variant="outline" className="text-[10px] font-semibold">
                    {category.doubles ? "Ganda" : "Tunggal"}
                  </Badge>
                </div>
                <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-600">
                  <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                  {category.eligibilityLabel}
                </p>
                <div className="mt-3 rounded-xl bg-slate-50 p-3 text-[11px] text-slate-600">
                  {LEAGUE_MAIN_EVENT_SLOTS} besar Beginner & {LEAGUE_MAIN_EVENT_SLOTS} besar
                  Intermediate lolos ke Main Event.
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            <h2 className="font-heading text-base font-bold text-slate-900">
              Ketentuan Turnamen Tennis Season 1
            </h2>
          </div>
          <ul className="mt-3 list-inside list-disc space-y-2 text-xs leading-relaxed text-slate-600">
            <li>
              Setiap komunitas punya <strong className="text-slate-800">Liga Komunitas</strong>{" "}
              sendiri. Peringkat dihitung dari pertandingan yang dicatat Host Komunitas dan
              sudah dikonfirmasi.
            </li>
            <li>
              Periode Liga Komunitas: <strong className="text-slate-800">{dateLabel(LEAGUE_START_DATE)}</strong>{" "}
              sampai <strong className="text-slate-800">{dateLabel(LEAGUE_END_DATE)}</strong>.
            </li>
            <li>
              Main Event akan diumumkan nanti. Estimasi pelaksanaan{" "}
              <strong className="text-slate-800">
                {dateLabel(LEAGUE_MAIN_EVENT_START)} – {dateLabel(LEAGUE_MAIN_EVENT_END)}
              </strong>
              .
            </li>
            <li>
              <strong className="text-rose-700">
                Pemain yang pernah mengikuti PORDA, PORPROV, atau PON tidak diperbolehkan pada
                turnamen ini.
              </strong>
            </li>
            <li>
              <strong className="text-slate-800">
                Semua pertandingan yang sudah dikonfirmasi dihitung ke MatchPoin Rating (MPR) dan
                rekor menang/kalah.
              </strong>
            </li>
            <li>
              <strong className="text-slate-800">
                Lolos ke Main Event: {LEAGUE_MAIN_EVENT_SLOTS} besar Beginner &{" "}
                {LEAGUE_MAIN_EVENT_SLOTS} besar Intermediate setiap kategori.
              </strong>{" "}
              Peringkat ditentukan oleh MatchPoin Rating (MPR) tertinggi.
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}