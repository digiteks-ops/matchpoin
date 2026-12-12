"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Clock, Trophy, Info } from "lucide-react";
import {
  LEAGUE_CATEGORIES,
  LEAGUE_ELIGIBILITY_STATEMENT,
  LEAGUE_NAME,
  LEAGUE_MAIN_EVENT_SLOTS,
  LEAGUE_SEASON,
} from "@/lib/tournaments/league";
import { formatIndonesianDate } from "@/lib/utils";

interface StandingRow {
  entryId: string;
  name: string;
  avatarUrl: string | null;
  province: string | null;
  cityName: string | null;
  points: number;
  wins: number;
  losses: number;
  matchesPlayed: number;
  gamesFor: number;
  gamesAgainst: number;
  gameDiff: number;
  rank: number;
  needsTiebreak: boolean;
  rating?: number | null;
}

interface ParticipantRow {
  userId: string;
  name: string;
  avatarUrl: string | null;
  province: string | null;
  cityName: string | null;
  joinedAt: string | null;
  status: string;
  rating?: number | null;
}

interface LeagueRow {
  id: string;
  name: string;
  category: string;
  season: string;
  start_date: string;
  end_date: string;
  status: string;
  max_participants: number;
}

/** Bentuk respons `/api/leagues/[category]` (server-side, melewati RLS). */
interface LeagueOverviewPayload {
  participants?: Array<{
    entryId: string;
    userId: string;
    name: string;
    avatarUrl: string | null;
    province: string | null;
    cityName: string | null;
    joinedAt: string | null;
    rating?: number | null;
  }>;
  standings?: Array<{
    entryId: string;
    name: string;
    avatarUrl: string | null;
    province: string | null;
    cityName: string | null;
    points: number;
    wins: number;
    losses: number;
    matchesPlayed: number;
    gamesFor: number;
    gamesAgainst: number;
    gameDiff: number;
    rank: number;
    needsTiebreak: boolean;
    rating?: number | null;
  }>;
}

// Satu sumber kategori: lihat src/lib/tournaments/league-core.mjs.
const CATEGORIES = LEAGUE_CATEGORIES;

/** Status liga dari database (enum) ditampilkan dalam Bahasa Indonesia. */
function leagueStatusLabel(status: string | null | undefined): string {
  switch (status) {
    case "registration_open":
      return "Klasemen dibuka";
    case "registration_closed":
      return "Pendaftaran ditutup";
    case "in_progress":
    case "ongoing":
      return "Sedang berlangsung";
    case "completed":
    case "finished":
      return "Selesai";
    case "cancelled":
      return "Dibatalkan";
    case "upcoming":
      return "Akan datang";
    default:
      return "Tidak tersedia";
  }
}

/** "Season 1 2027" -> "Season 1": tahun tidak ditampilkan di UI. */
function seasonLabel(value: string | null | undefined): string {
  const name = value?.trim() || LEAGUE_SEASON;
  return name.replace(/\s*\b(?:19|20)\d{2}\b\s*$/g, "").trim() || name;
}

/** Tanggal ISO (YYYY-MM-DD) -> "1 Des"; nilai kosong -> "-". */
function formatLeagueMonthDay(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(`${value.slice(0, 10)}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return value;
  return formatIndonesianDate(date, { day: "numeric", month: "short" });
}

export default function LeaguePage() {
  const [category, setCategory] = useState<string>("mens_singles");
  const [league, setLeague] = useState<LeagueRow | null>(null);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [countdown, setCountdown] = useState({ days: 0, hours: 0, minutes: 0 });

  const [provinceFilter, setProvinceFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");

  const selectedCategoryMeta = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  const loadLeagueData = useCallback(async () => {
    setProvinceFilter("all");
    setCityFilter("all");
    try {
      const supabase = createClient();

      // `tournaments` is the league container on this project.
      const { data: leagueRow } = await supabase
        .from("tournaments")
        .select("id, name, category, season, start_date, end_date, status, max_participants, is_league")
        .eq("category", category)
        .eq("is_league", true)
        .order("start_date", { ascending: true })
        .limit(1)
        .maybeSingle();

      const lg = (leagueRow as LeagueRow | null) ?? null;
      setLeague(lg);

      if (!lg) {
        setParticipants([]);
        setStandings([]);
        return;
      }

      // Peserta & klasemen dibaca lewat API server. Klasemen bersifat global:
      // semua pertandingan terkonfirmasi dihitung, tanpa pendaftaran khusus.
      const overviewResponse = await fetch(
        `/api/leagues/${encodeURIComponent(category)}`,
        { cache: "no-store" }
      );
      if (!overviewResponse.ok) {
        setParticipants([]);
        setStandings([]);
        return;
      }

      const overview = (await overviewResponse.json()) as LeagueOverviewPayload;
      const apiParticipants = overview.participants ?? [];

      setParticipants(
        apiParticipants.map((p) => ({
          userId: p.userId,
          name: p.name || "Pemain MATCHPOIN",
          avatarUrl: p.avatarUrl ?? null,
          province: p.province ?? null,
          cityName: p.cityName ?? null,
          joinedAt: p.joinedAt ?? null,
          status: "confirmed",
          rating: p.rating === null || p.rating === undefined ? null : Number(p.rating),
        }))
      );

      const apiStandings = overview.standings ?? [];
      setStandings(
        apiStandings.map((s) => ({
          entryId: s.entryId,
          name: s.name || "Peserta",
          avatarUrl: s.avatarUrl ?? null,
          province: s.province ?? null,
          cityName: s.cityName ?? null,
          points: Number(s.points ?? 0),
          wins: Number(s.wins ?? 0),
          losses: Number(s.losses ?? 0),
          matchesPlayed: Number(s.matchesPlayed ?? 0),
          gamesFor: Number(s.gamesFor ?? 0),
          gamesAgainst: Number(s.gamesAgainst ?? 0),
          gameDiff: Number(s.gameDiff ?? 0),
          rank: Number(s.rank ?? 0) || 0,
          needsTiebreak: Boolean(s.needsTiebreak),
          rating: s.rating === null || s.rating === undefined ? null : Number(s.rating),
        }))
      );
      return;
    } catch (err) {
      console.error("Error loading league:", err);
      setParticipants([]);
      setStandings([]);
    }
  }, [category]);

  useEffect(() => {
    loadLeagueData();
  }, [category, loadLeagueData]);

  useEffect(() => {
    if (!league?.end_date) return;
    const endDate = new Date(`${league.end_date}T23:59:59+08:00`);
    const tick = () => {
      const diff = endDate.getTime() - Date.now();
      if (diff <= 0) {
        setCountdown({ days: 0, hours: 0, minutes: 0 });
        return;
      }
      setCountdown({
        days: Math.floor(diff / 86400000),
        hours: Math.floor((diff % 86400000) / 3600000),
        minutes: Math.floor((diff % 3600000) / 60000),
      });
    };
    tick();
    const interval = setInterval(tick, 60000);
    return () => clearInterval(interval);
  }, [league?.end_date]);

  const provinces = useMemo(() => {
    const set = new Set<string>();
    participants.forEach((p) => {
      if (p.province) set.add(p.province);
    });
    return Array.from(set).sort();
  }, [participants]);

  const citiesForProvince = useMemo(() => {
    const set = new Set<string>();
    participants.forEach((p) => {
      if (provinceFilter !== "all" && p.province !== provinceFilter) return;
      if (p.cityName) set.add(p.cityName);
    });
    return Array.from(set).sort();
  }, [participants, provinceFilter]);

  useEffect(() => {
    if (cityFilter !== "all" && !citiesForProvince.includes(cityFilter)) setCityFilter("all");
}, [citiesForProvince, cityFilter]);

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell px-4 sm:px-6 space-y-8">
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
            <div className="min-w-0 space-y-3">
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold uppercase tracking-wider text-matchpoin-navy">
                <Trophy className="w-3.5 h-3.5 text-matchpoin-tennis" />
                <span className="whitespace-nowrap">{seasonLabel(league?.season)}</span>
              </div>
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
                {LEAGUE_NAME}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
              <Link href="/tournament">
                <Button variant="outline" size="sm" className="font-bold whitespace-nowrap">
                  Info Turnamen
                </Button>
              </Link>
              <div className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2">
                <Clock className="h-4 w-4 shrink-0 text-matchpoin-navy" />
                <span className="whitespace-nowrap text-xs font-bold text-matchpoin-navy">
                  {countdown.days}H {countdown.hours}J {countdown.minutes}M
                </span>
                <span className="whitespace-nowrap text-[10px] text-slate-500">sisa periode</span>
              </div>
            </div>
          </div>
          <p className="text-xs leading-relaxed text-slate-600 xl:whitespace-nowrap">
            Turnamen tenis komunitas Makassar dengan sistem Single Man, Double Man, dan Double Woman. Hasil pertandingan terkonfirmasi otomatis masuk ke klasemen global MatchPoint Rating (MPR).
          </p>
          <Badge
            variant="outline"
            className="w-fit whitespace-nowrap border-matchpoin-navy/20 bg-matchpoin-navy/5 text-[10px] font-bold uppercase tracking-wide text-matchpoin-navy"
          >
            {LEAGUE_MAIN_EVENT_SLOTS} Slot Pemain / Tim per Kategori Menuju Main Event
          </Badge>
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
          {CATEGORIES.map((c) => (
            <button key={c.id} onClick={() => setCategory(c.id)}
              className={`whitespace-nowrap rounded-lg border px-2 py-1.5 text-center text-[11px] font-semibold transition-all sm:px-4 sm:py-2 sm:text-xs ${category === c.id ? "bg-matchpoin-navy text-white border-matchpoin-navy" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}>
              {c.label}
            </button>
          ))}
        </div>

        <Card className="border-slate-200">
          <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div className="min-w-0">
              <div className="font-heading text-base font-bold text-slate-900">
                {selectedCategoryMeta.label} · {seasonLabel(league?.season)}
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Status</dt>
                  <dd className="mt-0.5 whitespace-nowrap text-xs font-semibold text-slate-800">
                    {leagueStatusLabel(league?.status)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Peserta</dt>
                  <dd className="mt-0.5 whitespace-nowrap text-xs font-semibold text-slate-800">
                    {standings.length}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Periode</dt>
                  <dd className="mt-0.5 whitespace-nowrap text-xs font-semibold text-slate-800">
                    {formatLeagueMonthDay(league?.start_date)} - {formatLeagueMonthDay(league?.end_date)}
                    {league?.end_date ? ` ${league.end_date.slice(0, 4)}` : ""}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Kuota Main Event</dt>
                  <dd className="mt-0.5 whitespace-nowrap text-xs font-semibold text-slate-800">
                    {LEAGUE_MAIN_EVENT_SLOTS} {selectedCategoryMeta.doubles ? "Tim" : "Pemain"}
                  </dd>
                </div>
              </dl>
            </div>
            <Badge variant="outline" className="w-fit shrink-0">
              {selectedCategoryMeta.doubles ? "Ganda" : "Tunggal"}
            </Badge>
          </CardContent>
        </Card>

        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row">
          <select value={provinceFilter} onChange={(e) => { setProvinceFilter(e.target.value); setCityFilter("all"); }}
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 sm:w-56">
            <option value="all">Semua Provinsi</option>
            {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}
            className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 sm:w-56">
            <option value="all">Semua Kota/Kabupaten</option>
            {citiesForProvince.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {(provinceFilter !== "all" || cityFilter !== "all") && (
            <Button variant="outline" size="sm" onClick={() => { setProvinceFilter("all"); setCityFilter("all"); }}>Reset Filter Lokasi</Button>
          )}
        </div>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <Info className="mt-0.5 h-5 w-5 shrink-0 text-matchpoin-navy" />
            <div className="min-w-0">
              <h2 className="font-heading text-base font-bold text-slate-900">Seleksi Main Event</h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">
                Peringkat teratas leaderboard berhak mendaftar pada Main Event sesuai kuota{" "}
                {LEAGUE_MAIN_EVENT_SLOTS} slot pemain/tim di setiap kategori.
              </p>
              <p className="mt-3 text-xs font-semibold text-slate-700">Syarat Main Event:</p>
              <ul className="mt-1 list-inside list-disc space-y-1 text-xs leading-relaxed text-slate-500">
                <li>{LEAGUE_ELIGIBILITY_STATEMENT}</li>
                <li>Minimal ikut 10x pertandingan di MatchPoin.</li>
              </ul>
              <Link href="/leaderboard" className="mt-4 inline-flex">
                <Button variant="tennis" size="sm" className="font-bold text-matchpoin-navy">
                  Lihat Leaderboard →
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
