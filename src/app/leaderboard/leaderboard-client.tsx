"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Pagination } from "@/components/ui/pagination";
import { CommunityLogo } from "@/components/community/community-logo";
import { PlayerName } from "@/components/players/player-name";
import { formatRatingValue } from "@/lib/players/player-name-core.mjs";
import { CalibrationBadge } from "@/components/players/calibration-badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Trophy, Search, MapPin, Medal, Crown, TrendingUp, Users, Building2 } from "lucide-react";
import { RATING_TIERS } from "@/lib/rating/rating-tier-core.mjs";
import { MPR_STARTING_RATING } from "@/lib/rating/mpr-core.mjs";
import { DEFAULT_PROVINCE, findDefaultCity } from "@/lib/constants/location";
import {
  fetchPublicPlayerPage,
  type SupabasePublicPlayer,
  type SupabasePlayerCity,
} from "@/lib/players/public-player-client";
import { LEADERBOARD_PAGE_SIZE, parsePageParam } from "@/lib/players/pagination";

/**
 * Filter kelas MPR di atas daftar peringkat. Mengikuti gaya filter kartu
 * Kualifikasi Turnamen: lima kelas MPR termasuk Advanced.
 */
const LEVEL_FILTERS = RATING_TIERS.map((tier) => ({
  value: tier.level,
  label: tier.label,
}));

interface LeaderboardRow {
  userId: string;
  name: string;
  rating: number;
  peakRating: number;
  matchesPlayed: number;
  validMatchCount: number;
  wins: number;
  losses: number;
  winRate: number;
  province: string;
  cityName: string;
  cityId: string | null;
  selfAssessedLevel: string | null;
}

interface CityOption {
  id: string;
  name: string;
  province: string;
}

interface CommunityRanking {
  id: string;
  name: string;
  city: string | null;
  logoUrl: string | null;
  memberCount: number;
  totalValidMatches: number;
}

interface LeaderboardResponse {
  success: boolean;
  players: SupabasePublicPlayer[];
  cities: SupabasePlayerCity[];
  communities?: CommunityRanking[];
  page?: number;
  pageSize?: number;
  total?: number;
  totalPages?: number;
  message?: string;
}

function leaderboardRow(player: SupabasePublicPlayer): LeaderboardRow {
  const matchesPlayed = player.matchesPlayed ?? 0;
  const validMatchCount = player.validMatchCount ?? 0;
  const wins = player.wins ?? 0;
  return {
    userId: player.userId,
    name: player.fullName || player.displayName || "Pemain MATCHPOIN",
    rating: player.currentRating ?? MPR_STARTING_RATING,
    peakRating: player.peakRating ?? player.currentRating ?? MPR_STARTING_RATING,
    matchesPlayed,
    validMatchCount,
    wins,
    losses: player.losses ?? 0,
    winRate: matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0,
    province: player.province || "",
    cityName: player.cityName || "Makassar",
    cityId: player.cityId,
    selfAssessedLevel: player.selfAssessedLevel,
  };
}

function provinceOptionsFrom(cities: CityOption[]): string[] {
  return Array.from(new Set(cities.map((city) => city.province).filter(Boolean))).sort();
}


export default function LeaderboardClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const page = parsePageParam(searchParams.get("page"));
  const search = (searchParams.get("q") ?? "").trim();
  const locationParam = searchParams.get("province");
  const province = locationParam ?? "";
  const selectedCity = searchParams.get("city") ?? "";
  const selectedLevel = searchParams.get("level") ?? "all";

  const [rows, setRows] = useState<LeaderboardRow[]>([]);
  const [cities, setCities] = useState<CityOption[]>([]);
  const [communityRankings, setCommunityRankings] = useState<CommunityRanking[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [dataPage, setDataPage] = useState(1);
  const [pageSize, setPageSize] = useState(LEADERBOARD_PAGE_SIZE);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState(search);
  const defaultLocationApplied = useRef(false);
  const [defaultLocationFailed, setDefaultLocationFailed] = useState(false);

  const updateParams = useCallback(
    (
      updates: Record<string, string | null | undefined>,
      options: { resetPage?: boolean; push?: boolean } = {}
    ) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value === null || value === undefined || value === "") params.delete(key);
        else params.set(key, value);
      }
      if (options.resetPage) params.delete("page");
      const queryString = params.toString();
      const href = queryString ? `${pathname}?${queryString}` : pathname;
      const navigate = options.push ? router.push : router.replace;
      navigate(href, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  // Lokasi bawaan (Sulawesi Selatan / Makassar) dipasang sekali, setelah daftar
  // kota tersedia. URL ikut diperbarui supaya tautan tetap bisa dibagikan.
  useEffect(() => {
    if (locationParam !== null || defaultLocationApplied.current) return;

    let active = true;
    fetchPublicPlayerPage({ page: 1, pageSize: LEADERBOARD_PAGE_SIZE, order: "rating" })
      .then((result) => {
        if (!active) return;
        defaultLocationApplied.current = true;
        const params = new URLSearchParams(searchParams.toString());
        if (result.cities.some((item) => item.province === DEFAULT_PROVINCE)) {
          params.set("province", DEFAULT_PROVINCE);
          const defaultCity = findDefaultCity(result.cities);
          params.set("city", defaultCity?.id ?? "all");
        } else {
          params.set("province", "all");
          params.set("city", "all");
        }
        const queryString = params.toString();
        router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
      })
      .catch(() => {
        if (active) {
          defaultLocationApplied.current = true;
          setDefaultLocationFailed(true);
        }
      });

    return () => {
      active = false;
    };
  }, [locationParam, pathname, router, searchParams]);

  const applyResponse = useCallback((result: LeaderboardResponse) => {
    const cityOptions = (result.cities ?? []).map(({ id, name, province: prov }) => ({
      id,
      name,
      province: prov,
    }));
    setCities(cityOptions);
    setRows((result.players ?? []).map(leaderboardRow));
    setCommunityRankings(result.communities ?? []);
    setTotal(result.total ?? (result.players ?? []).length);
    setTotalPages(result.totalPages ?? 1);
    setPageSize(result.pageSize ?? LEADERBOARD_PAGE_SIZE);
    setDataPage(result.page ?? 1);
  }, []);

  useEffect(() => {
    if (locationParam === null && !defaultLocationApplied.current && !defaultLocationFailed) return;

    let active = true;
    const controller = new AbortController();

    async function load() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const params = new URLSearchParams();
        params.set("page", String(page));
        params.set("limit", String(LEADERBOARD_PAGE_SIZE));
        if (search) params.set("search", search);
        if (province && province !== "all") params.set("province", province);
        if (selectedCity && selectedCity !== "all") params.set("city", selectedCity);
        if (selectedLevel !== "all") params.set("level", selectedLevel);

        const response = await fetch(`/api/leaderboard?${params}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const result = (await response.json().catch(() => null)) as LeaderboardResponse | null;
        if (!response.ok || !result || !result.success) {
          throw new Error(result?.message || "Respons leaderboard tidak valid.");
        }
        if (!active) return;

        applyResponse(result);

        // Halaman di luar rentang dijepit server; samakan URL.
        if (result.page !== undefined && result.page !== page) {
          const nextParams = new URLSearchParams(searchParams.toString());
          if (result.page <= 1) nextParams.delete("page");
          else nextParams.set("page", String(result.page));
          const queryString = nextParams.toString();
          router.replace(queryString ? `${pathname}?${queryString}` : pathname, {
            scroll: false,
          });
          return;
        }

        setIsLoading(false);
      } catch (err) {
        if (!active || (err instanceof DOMException && err.name === "AbortError")) return;
        console.error("Error loading leaderboard:", err);
        setLoadError("Gagal memuat leaderboard. Coba lagi.");
        setIsLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [
    page,
    search,
    province,
    selectedCity,
    selectedLevel,
    locationParam,
    defaultLocationFailed,
    pathname,
    router,
    searchParams,
    applyResponse,
  ]);

  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput.trim() === search) return;
      updateParams({ q: searchInput.trim() }, { resetPage: true, push: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, updateParams]);

  const provinceOptions = useMemo(() => provinceOptionsFrom(cities), [cities]);

  const filteredCities = useMemo(() => {
    if (province === "all" || province === "") return cities;
    return cities.filter((c) => c.province === province);
  }, [cities, province]);

  useEffect(() => {
    if (!selectedCity || selectedCity === "all" || cities.length === 0) return;
    if (!filteredCities.some((c) => c.id === selectedCity)) {
      updateParams({ city: "all" }, { resetPage: true });
    }
  }, [filteredCities, selectedCity, cities.length, updateParams]);

  const rankedRows = useMemo(() => {
    const offset = (dataPage - 1) * pageSize;
    return rows.map((row, index) => ({
      ...row,
      rank: offset + index + 1,
    }));
  }, [rows, dataPage, pageSize]);

  // Podium = 3 teratas dari seluruh dataset (hanya di halaman 1).
  const podium = dataPage === 1 ? rankedRows.slice(0, 3) : [];
  const rangeStart = total === 0 ? 0 : (dataPage - 1) * pageSize + 1;
  const rangeEnd = total === 0 ? 0 : rangeStart + rows.length - 1;

  const hrefForPage = useCallback(
    (target: number) => {
      const params = new URLSearchParams(searchParams.toString());
      if (target <= 1) params.delete("page");
      else params.set("page", String(target));
      const queryString = params.toString();
      return queryString ? `${pathname}?${queryString}` : pathname;
    },
    [pathname, searchParams]
  );

  // Filter kelas MPR selalu tampil — termasuk saat filter yang dipilih belum
  // punya pemain — supaya pengguna bisa melihat kelas aktif dan berpindah kelas.
  const levelFilterBar = (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 px-3 py-3 sm:px-5">
      {LEVEL_FILTERS.map((option) => {
        const active = selectedLevel === option.value;
        return (
          <Button
            key={option.value}
            type="button"
            size="sm"
            variant={active ? "tennis" : "outline"}
            className={
              active
                ? "text-[11px] font-bold text-matchpoin-navy"
                : "text-[11px] font-semibold"
            }
            onClick={() =>
              updateParams(
                { level: active ? null : option.value },
                { resetPage: true, push: true }
              )
            }
          >
            {option.label}
          </Button>
        );
      })}
    </div>
  );

  return (
    <div className="flex-1 bg-court py-8 md:py-12">
      <div className="page-shell space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-line bg-paper px-3 py-1 font-display text-xs font-semibold uppercase tracking-[0.14em] text-ink">
              <Trophy className="w-3.5 h-3.5 text-matchpoin-tennis" />
              <span>Peringkat Pemain</span>
            </div>
            <div className="flex flex-wrap items-baseline gap-2">
              <h1 className="font-heading text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Leaderboard MATCHPOIN</h1>
              <Badge variant="outline" className="text-xs font-bold uppercase text-matchpoin-tennis border-matchpoin-tennis/20 bg-matchpoin-tennis/5">
                Season 1 Turnamen
              </Badge>
            </div>
            <p className="text-slate-600 text-xs sm:text-sm max-w-xl leading-relaxed">
              Peringkat berdasarkan MPR (MatchPoin Rating) dari pertandingan yang telah dikonfirmasi.
            </p>
            <p className="text-[11px] text-slate-500 max-w-xl leading-relaxed">
              MPR setiap pemain berasal dari penilaian diri sendiri saat mendaftar. Pemain
              dengan status <strong className="font-bold text-slate-600">Kalibrasi (K)</strong>{" "}
              ditandai di samping nama sampai menyelesaikan 3 pertandingan valid; setelah itu
              status K hilang dan MPR sepenuhnya mengikuti hasil pertandingan.
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/players">
              <Button variant="outline">Cari Sparring</Button>
            </Link>
            <Link href="/matches">
              <Button variant="tennis" className="text-matchpoin-navy font-bold">
                Buat Pertandingan
              </Button>
            </Link>
          </div>
        </div>

        <div className="bg-paper p-4 rounded-xl border border-line space-y-3">
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 pb-3">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-matchpoin-tennis/15 text-matchpoin-navy">
              <Users className="h-3.5 w-3.5" />
            </span>
            <h2 className="font-heading text-sm font-bold text-slate-900">Cari Pemain</h2>
            <span className="text-[11px] text-slate-500">
              Cari nama pemain di seluruh data, lalu lihat peringkatnya.
            </span>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="leaderboard-search" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Cari Pemain</Label>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <Input
                  id="leaderboard-search"
                  type="search"
                  placeholder="Cari nama pemain..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="h-10 pl-9 bg-slate-50 border-slate-200 text-sm"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="leaderboard-province" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Provinsi</Label>
              <select
                id="leaderboard-province"
                value={province || "all"}
                onChange={(e) => {
                  const val = e.target.value;
                  updateParams(
                    { province: val, city: val === "all" ? "all" : null },
                    { resetPage: true, push: true }
                  );
                }}
                className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-matchpoin-tennis"
              >
                <option value="all">Semua Provinsi</option>
                {provinceOptions.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <Label htmlFor="leaderboard-city" className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Kota/Kab</Label>
              <select
                id="leaderboard-city"
                value={selectedCity || "all"}
                onChange={(e) => {
                  updateParams({ city: e.target.value }, { resetPage: true, push: true });
                }}
                className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus:border-matchpoin-tennis"
              >
                <option value="all">Semua Kota</option>
                {filteredCities.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs text-slate-500">
            <span>
              {isLoading ? (
                <>Memuat peringkat...</>
              ) : total > 0 ? (
                <>
                  Menampilkan <strong>{rangeStart}–{rangeEnd}</strong> dari{" "}
                  <strong>{total}</strong> pemain.
                </>
              ) : (
                <>Tidak ada pemain untuk filter ini.</>
              )}
            </span>
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-32 rounded-2xl bg-white border border-slate-200 animate-pulse" />
            ))}
          </div>
        ) : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError}
          </div>
        ) : rows.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            {levelFilterBar}
            <div className="p-4 sm:p-6">
              <EmptyState
                icon={Trophy}
                title="Belum Ada Peringkat"
                description="Tidak ada pemain yang cocok dengan pencarian atau filter ini."
                className="border-0 bg-transparent"
                action={
                  <Link href="/register">
                    <Button variant="tennis" className="text-matchpoin-navy font-bold">
                      Daftar Pemain
                    </Button>
                  </Link>
                }
              />
            </div>
          </div>
        ) : (
          <>
            {podium.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {podium.map((p, index) => (
                  <Card
                    key={p.userId}
                    className={`border-slate-200 ${index === 0 ? "bg-matchpoin-navy text-white" : "bg-white"}`}
                  >
                    <CardContent className="p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <div
                          className={`w-10 h-10 rounded-full flex items-center justify-center font-black font-heading ${
                            index === 0
                              ? "bg-matchpoin-tennis text-matchpoin-navy"
                              : "bg-slate-100 text-slate-700"
                          }`}
                        >
                          {p.rank}
                        </div>
                        {index === 0 ? (
                          <Crown className="w-6 h-6 text-matchpoin-tennis" />
                        ) : (
                          <Medal className="w-5 h-5 text-slate-400" />
                        )}
                      </div>
                      <div>
                        <p className={`flex items-center gap-1.5 font-bold font-heading ${index === 0 ? "text-white" : "text-slate-900"}`}>
                          <span className="truncate"><PlayerName name={p.name} /></span>
                          <CalibrationBadge validMatchCount={p.validMatchCount} />
                        </p>
                        <p className={`text-xs flex items-center gap-1 ${index === 0 ? "text-slate-300" : "text-slate-500"}`}>
                          <MapPin className="w-3 h-3" />
                          {p.cityName}
                        </p>
                      </div>
                      <div className="flex items-end justify-between">
                        <div>
                          <p className={`text-[10px] uppercase font-bold ${index === 0 ? "text-slate-400" : "text-slate-400"}`}>
                            Rating
                          </p>
                          <p className={`text-2xl font-extrabold font-heading ${index === 0 ? "text-matchpoin-tennis" : "text-matchpoin-navy"}`}>
                            {formatRatingValue(p.rating) ?? "0"}
                          </p>
                        </div>
                        <div className="text-right text-xs">
                          <p className={index === 0 ? "text-slate-300" : "text-slate-500"}>
                            {p.wins}W {p.losses}L
                          </p>
                          <p className={index === 0 ? "text-slate-400" : "text-slate-400"}>{p.matchesPlayed} match</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
              {levelFilterBar}
              <table className="w-full table-fixed text-sm">
                  <colgroup>
                    <col className="w-[54%] sm:w-[34%]" />
                    <col className="hidden w-[18%] sm:table-column" />
                    <col className="hidden w-[18%] sm:table-column" />
                    <col className="w-[20%] sm:w-[16%]" />
                    <col className="w-[26%] sm:w-[14%]" />
                  </colgroup>
                  <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-200">
                    <tr>
                      <th scope="col" className="px-3 py-3 text-left sm:px-5">Pemain</th>
                      <th scope="col" className="hidden px-3 py-3 text-left sm:px-5 sm:table-cell">Provinsi</th>
                      <th scope="col" className="hidden px-3 py-3 text-left sm:px-5 sm:table-cell">Kota/Kab</th>
                      <th scope="col" className="px-3 py-3 text-left sm:px-5">MPR</th>
                      <th scope="col" className="px-3 py-3 text-center sm:px-5">Tantang</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rankedRows.map((p) => (
                      <tr key={p.userId} className="h-14">
                        <td className="px-3 py-2 align-middle sm:px-5">
                          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                            <span className="w-5 sm:w-6 shrink-0 text-center text-xs font-bold text-slate-500">{p.rank}</span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <Link href={`/players/${p.userId}`} className="min-w-0 truncate font-semibold text-slate-900 hover:text-matchpoin-navy">
                                  <PlayerName name={p.name} />
                                </Link>
                                <CalibrationBadge validMatchCount={p.validMatchCount} />
                              </div>
                              <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[10px] leading-tight">
                                <span className="truncate text-slate-500">
                                  {p.cityName || "-"}
                                </span>
                                <span className="text-slate-300">•</span>
                                <span className="whitespace-nowrap text-slate-400">
                                  {p.wins}W {p.losses}L
                                </span>
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hidden px-3 py-2 align-middle sm:table-cell sm:px-5 text-xs text-slate-600 sm:table-cell">
                          <span className="block truncate">{p.province || "-"}</span>
                        </td>
                        <td className="hidden px-3 py-2 align-middle sm:table-cell sm:px-5 text-xs text-slate-600 sm:table-cell">
                          <span className="block truncate">{p.cityName || "-"}</span>
                        </td>
                        <td className="px-1.5 py-2 align-middle sm:px-5">
                          <span className="stat-num block text-sm font-bold text-matchpoin-navy tabular-nums sm:text-base">
                            {formatRatingValue(p.rating) ?? "0"}
                          </span>
                        </td>
                        <td className="px-1.5 py-2 align-middle sm:px-5">
                          <Link
                            href={`/matches/new?invite=${p.userId}`}
                            className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg border border-matchpoin-navy/20 bg-matchpoin-navy/[0.06] px-1 py-1.5 text-[9px] font-bold text-matchpoin-navy hover:bg-matchpoin-navy/[0.12] sm:px-2.5 sm:text-[11px]"
                          >
                            Ajak Sparring
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </table>
              <div className="border-t border-slate-100 px-5 py-4">
                <Pagination page={dataPage} totalPages={totalPages} hrefForPage={hrefForPage} />
              </div>
            </div>
          </>
        )}

        {!isLoading && !loadError && communityRankings.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm overflow-hidden">
            <div className="flex items-center gap-2 border-b border-slate-200 px-5 py-4">
              <Building2 className="h-4 w-4 text-matchpoin-tennis" />
              <h2 className="font-heading text-sm font-bold text-slate-900">Peringkat Komunitas</h2>
              <Link href="/communities" className="ml-auto text-xs font-semibold text-matchpoin-navy hover:underline">
                Semua Komunitas
              </Link>
            </div>
            <table className="w-full table-fixed text-sm">
              <colgroup>
                <col className="w-[10%] sm:w-[10%]" />
                <col className="w-[42%] sm:w-[44%]" />
                <col className="hidden w-[16%] sm:table-column" />
                <col className="w-[15%] sm:w-[15%]" />
                <col className="w-[15%] sm:w-[15%]" />
              </colgroup>
              <thead className="bg-slate-50 text-[8px] font-bold uppercase tracking-tight text-slate-400 border-b border-slate-200 sm:text-[10px] sm:tracking-wider">
                <tr>
                  <th scope="col" className="px-1 py-3 text-left sm:px-5">#</th>
                  <th scope="col" className="px-1 py-3 text-center sm:px-5">Komunitas</th>
                  <th scope="col" className="hidden px-3 py-3 text-left sm:px-5 sm:table-cell">Kota</th>
                  <th scope="col" className="whitespace-nowrap px-1 py-3 text-center sm:px-5">Anggota</th>
                  <th scope="col" className="whitespace-nowrap px-1 py-3 text-center sm:px-5">Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {communityRankings.map((c, index) => (
                    <tr key={c.id} className="h-14">
                      <td className="px-1.5 py-2 align-middle sm:px-5 text-xs font-bold text-slate-500">{index + 1}</td>
                      <td className="px-1.5 py-2 align-middle sm:px-5">
                        <div className="flex items-center gap-2">
                          <CommunityLogo src={c.logoUrl} name={c.name} size="xs" />
                          <Link href={`/communities/${c.id}`} className="block truncate font-semibold text-slate-900 hover:text-matchpoin-navy">
                            {c.name}
                          </Link>
                        </div>
                      </td>
                      <td className="hidden px-3 py-2 align-middle sm:table-cell sm:px-5 text-xs text-slate-600 sm:table-cell">
                        <span className="block truncate">{c.city || "-"}</span>
                      </td>
                      <td className="px-1.5 py-2 align-middle sm:px-5 text-center text-xs text-slate-600">{c.memberCount}</td>
                      <td className="px-1.5 py-2 align-middle sm:px-5 text-center text-xs font-semibold text-slate-700">{c.totalValidMatches}</td>
                    </tr>
                  ))}
                </tbody>
            </table>
          </div>
        )}

        <div className="bg-white border border-slate-200 rounded-xl p-4 flex items-start gap-3 text-xs text-slate-500">
          <TrendingUp className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
          <p>
            Rating diperbarui hanya setelah hasil pertandingan dikonfirmasi oleh kedua pihak atau melewati batas sanggahan 24 jam.
          </p>
        </div>
      </div>
    </div>
  );
}