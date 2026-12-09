"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { PlayerName } from "@/components/players/player-name";
import { Clock, Trophy, Users, Loader2, MapPin, ListChecks, Info } from "lucide-react";
import {
  LEAGUE_CATEGORIES,
  LEAGUE_ELIGIBILITY_STATEMENT,
  LEAGUE_NAME,
  LEAGUE_MAIN_EVENT_SLOTS,
} from "@/lib/tournaments/league";
import { formatIndonesianDate } from "@/lib/utils";
import { DEFAULT_CITY_NAME, DEFAULT_PROVINCE } from "@/lib/constants/location";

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

/** Tanggal ISO (YYYY-MM-DD) -> "1 Des 2026"; nilai kosong -> "-". */
function formatLeagueDate(value: string | null | undefined): string {
  if (!value) return "-";
  const date = new Date(`${value.slice(0, 10)}T00:00:00+08:00`);
  if (Number.isNaN(date.getTime())) return value;
  return formatIndonesianDate(date, { day: "numeric", month: "short", year: "numeric" });
}

/** Nama turnamen tersimpan sebagai "Liga" di database; UI memakai "Turnamen". */
function displayTournamentName(value: string | null | undefined): string {
  if (!value) return LEAGUE_NAME;
  return value.replace(/\bLiga\b/g, "Turnamen");
}

export default function LeaguePage() {
  const [category, setCategory] = useState<string>("mens_singles");
  const [league, setLeague] = useState<LeagueRow | null>(null);
  const [participants, setParticipants] = useState<ParticipantRow[]>([]);
  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [countdown, setCountdown] = useState({ days: 0, hours: 0, minutes: 0 });

  const [provinceFilter, setProvinceFilter] = useState("all");
  const [cityFilter, setCityFilter] = useState("all");

  const selectedCategoryMeta = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  const loadLeagueData = useCallback(async () => {
    setIsLoading(true);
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
    } finally {
      setIsLoading(false);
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

  const filteredParticipants = useMemo(
    () =>
      participants.filter((p) => {
        if (provinceFilter !== "all" && p.province !== provinceFilter) return false;
        if (cityFilter !== "all" && p.cityName !== cityFilter) return false;
        return true;
      }),
    [participants, provinceFilter, cityFilter]
  );

  const filteredStandings = useMemo(() => {
    const filtered = standings.filter((s) => {
      if (provinceFilter !== "all" && s.province !== provinceFilter) return false;
      if (cityFilter !== "all" && s.cityName !== cityFilter) return false;
      return true;
    });
    return [...filtered].sort(
      (a, b) =>
        (b.rating ?? 0) - (a.rating ?? 0) ||
        b.wins - a.wins ||
        b.matchesPlayed - a.matchesPlayed ||
        a.name.localeCompare(b.name)
    );
  }, [standings, provinceFilter, cityFilter]);

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell px-4 sm:px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-matchpoin-navy bg-white border border-slate-200 px-3 py-1 rounded-full">
              <Trophy className="w-3.5 h-3.5 text-matchpoin-tennis" />
              <span>{league?.season || "Season 1 Turnamen"}</span>
            </div>
            <h1 className="text-3xl font-extrabold font-heading text-slate-900 tracking-tight">{LEAGUE_NAME}</h1>
            <p className="text-slate-600 text-xs sm:text-sm max-w-xl leading-relaxed">
              Klasemen {displayTournamentName(league?.name)} per kategori (Single Man, Double Man,
              Double Woman). Turnamen ini <strong>tanpa pendaftaran khusus</strong>: setiap pemain
              yang hasil pertandingannya sudah dikonfirmasi langsung masuk klasemen global —
              baik pertandingan yang dibuat host maupun pemain biasa.
            </p>
            <Badge variant="outline" className="border-emerald-200 text-emerald-700 bg-emerald-50 w-fit">
              Klasemen Global · {LEAGUE_MAIN_EVENT_SLOTS} besar Beginner &amp; Intermediate per kategori ke Main Event
            </Badge>
          </div>
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <Link href="/tournament">
              <Button variant="outline" className="font-bold">Info Turnamen</Button>
            </Link>
            <div className="bg-white border border-slate-200 rounded-xl p-3 text-center">
              <Clock className="w-5 h-5 text-matchpoin-navy mb-1 mx-auto" />
              <div className="text-xs font-bold text-matchpoin-navy">{countdown.days}H {countdown.hours}J {countdown.minutes}M</div>
              <div className="text-[10px] text-slate-500">sisa periode turnamen</div>
            </div>
          </div>
        </div>

        <div className="flex gap-2 overflow-x-auto pb-2">
          {CATEGORIES.map((c) => (
            <button key={c.id} onClick={() => setCategory(c.id)}
              className={`px-4 py-2 rounded-lg text-xs font-semibold border transition-all whitespace-nowrap ${category === c.id ? "bg-matchpoin-navy text-white border-matchpoin-navy" : "bg-white text-slate-700 border-slate-300 hover:bg-slate-50"}`}>
              {c.label}
            </button>
          ))}
        </div>

        <Card className="border-slate-200">
          <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="font-bold text-slate-800">{selectedCategoryMeta.label} · {league?.season ?? "-"}</div>
              <div className="text-slate-500">Status turnamen: <strong>{leagueStatusLabel(league?.status)}</strong> · Peserta terklasemen: <strong>{standings.length}</strong></div>
              <div className="text-slate-500">
                Periode turnamen: {formatLeagueDate(league?.start_date)} s/d {formatLeagueDate(league?.end_date)}
              </div>
            </div>
            <Badge variant="outline" className="w-fit">
              {selectedCategoryMeta.doubles ? "Ganda" : "Tunggal"}
            </Badge>
          </CardContent>
        </Card>

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3 text-xs text-slate-600">
          <Info className="w-4 h-4 text-matchpoin-navy shrink-0 mt-0.5" />
          <p>
            <strong className="text-slate-800">Tanpa pendaftaran khusus.</strong> Syarat siapa saja
            yang boleh ikut Main Event akan diumumkan menyusul. Klasemen dihitung global dari semua
            pertandingan terkonfirmasi pada kategori ini.
          </p>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-sm flex flex-col sm:flex-row gap-3">
          <select value={provinceFilter} onChange={(e) => { setProvinceFilter(e.target.value); setCityFilter("all"); }}
            className="h-10 w-full sm:w-56 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            <option value="all">Semua Provinsi</option>
            {provinces.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}
            className="h-10 w-full sm:w-56 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700">
            <option value="all">Semua Kota/Kabupaten</option>
            {citiesForProvince.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {(provinceFilter !== "all" || cityFilter !== "all") && (
            <Button variant="outline" size="sm" onClick={() => { setProvinceFilter("all"); setCityFilter("all"); }}>Reset Filter Lokasi</Button>
          )}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-20 rounded-2xl bg-white border border-slate-200 animate-pulse" />)}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="border-slate-200">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2">
                  <Users className="w-4 h-4" /> Peserta Klasemen ({filteredParticipants.length}
                  {filteredParticipants.length !== participants.length
                    ? ` dari ${participants.length}`
                    : ""}
                  )
                </CardTitle>
                <CardDescription className="text-xs">
                  Pemain dengan hasil pertandingan terkonfirmasi di kategori {selectedCategoryMeta.label}
                  {filteredParticipants.length !== participants.length
                    ? " (difilter sesuai lokasi)."
                    : "."}
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {filteredParticipants.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">Belum ada peserta {provinceFilter !== "all" || cityFilter !== "all" ? "untuk filter lokasi ini." : "di kategori ini."}</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredParticipants.map((p) => (
                      <div key={p.userId} className="px-4 py-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 truncate">
                            <PlayerName name={p.name} rating={p.rating} ratingClassName="font-medium text-[10px] text-slate-500" />
                          </div>
                          <div className="text-slate-500 flex items-center gap-1"><MapPin className="w-3 h-3" /> {[p.cityName, p.province].filter(Boolean).join(", ") || "Lokasi belum diisi"}</div>
                        </div>
                        <Badge variant="success" className="text-[10px] shrink-0">Terkonfirmasi</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-200 lg:col-span-1">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm flex items-center gap-2"><ListChecks className="w-4 h-4" /> Klasemen Kategori</CardTitle>
                <CardDescription className="text-xs">Peringkat MatchPoin Rating (MPR) global (kategori {selectedCategoryMeta.label}).</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {filteredStandings.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500">Belum ada data klasemen untuk ditampilkan.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {filteredStandings.map((s, index) => (
                      <div key={s.entryId} className="px-4 py-3 grid grid-cols-12 gap-2 items-center text-xs">
                        {/* Nomor urut dihitung ulang setelah filter lokasi, agar tidak
                            melompat (3, 4, 6, ...) saat sebagian peserta disembunyikan. */}
                        <div className="col-span-1 font-bold text-slate-500">{index + 1}</div>
                        <div className="col-span-6 min-w-0">
                          <div className="font-semibold text-slate-800 truncate">
                            <PlayerName name={s.name} rating={s.rating} ratingClassName="font-medium text-[10px] text-slate-500" />
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">{[s.cityName, s.province].filter(Boolean).join(", ") || "Lokasi belum diisi"}</div>
                        </div>
                        <div className="col-span-2 text-center">
                          <div className="font-extrabold text-matchpoin-navy">{s.rating === null || s.rating === undefined ? "-" : Math.round(s.rating)}</div>
                          <div className="text-[10px] text-slate-400">MPR</div>
                        </div>
                        <div className="col-span-3 text-right text-[10px] text-slate-600">
                          <div><span className="text-emerald-600 font-bold">{s.wins}</span>W · <span className="text-rose-600 font-bold">{s.losses}</span>L · {s.matchesPlayed}M</div>
                          <div>GD {s.gameDiff >= 0 ? "+" : ""}{s.gameDiff}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3 text-xs text-slate-500">
          <Trophy className="w-4 h-4 text-matchpoin-tennis shrink-0 mt-0.5" />
          <p>
            Peringkat klasemen ditentukan berdasarkan MatchPoin Rating (MPR) tertinggi, jumlah kemenangan, selisih game, lalu jumlah pertandingan. Pertandingan Walkover (WO) dicatat 8–0 / 0–8 dan tidak mengubah MPR. Klasemen dipisah per kategori dan hanya menghitung hasil yang sudah dikonfirmasi. Syarat keikutsertaan Main Event: {LEAGUE_ELIGIBILITY_STATEMENT}
          </p>
        </div>
      </div>
    </div>
  );
}
