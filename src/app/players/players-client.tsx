"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PlayerCard } from "@/components/players/player-card";
import { PlayerCardSkeleton } from "@/components/players/player-card-skeleton";
import { Pagination } from "@/components/ui/pagination";
import { formatPlayerName } from "@/lib/players/player-name-core.mjs";
import { EmptyState } from "@/components/ui/empty-state";
import { GuestModal } from "@/components/ui/guest-modal";
import { createClient } from "@/lib/supabase/client";
import { MPR_STARTING_RATING } from "@/lib/rating/mpr-core.mjs";
import {
  DEFAULT_PROVINCE,
  findDefaultCity,
} from "@/lib/constants/location";
import {
  fetchPublicPlayerPage,
  type SupabasePublicPlayer,
} from "@/lib/players/public-player-client";
import { PLAYERS_PAGE_SIZE, parsePageParam } from "@/lib/players/pagination";
import { Users, Search, MapPin, UserPlus, X, Loader2, Clock } from "lucide-react";
import type { FullPlayerProfile } from "@/types/database.types";
import type { User } from "@supabase/supabase-js";
import { RATING_TIER_OPTIONS } from "@/lib/rating/rating-tier-core.mjs";

interface CityOption {
  id: string;
  name: string;
  province: string;
}

/** Urutan direktori pemain. Default: yang paling baru login di atas. */
type PlayerSort = "last_active" | "name" | "level";

const PLAYER_SORT_LABELS: Record<PlayerSort, string> = {
  last_active: "Terakhir login",
  name: "Nama (A–Z)",
  level: "Level",
};

function normalizeSort(value: string | null): PlayerSort {
  return value === "name" || value === "level" ? value : "last_active";
}

function mapPublicPlayer(player: SupabasePublicPlayer): FullPlayerProfile {
  const matchesPlayed = player.matchesPlayed ?? 0;
  const validMatchCount = player.validMatchCount ?? 0;
  const wins = player.wins ?? 0;
  const losses = player.losses ?? 0;
  return {
    userId: player.userId,
    email: null,
    fullName: player.fullName || player.displayName || "Pemain Tenis",
    displayName: player.displayName || "Pemain MATCHPOIN",
    avatarUrl: player.avatarUrl,
    gender: player.gender,
    cityId: player.cityId,
    cityName: player.cityName || "Lokasi belum diisi",
    province: player.province,
    bio: player.bio,
    preferredHand: player.preferredHand,
    backhand: player.backhand,
    playFrequency: player.playFrequency ?? "weekly",
    selfAssessedLevel: (player.selfAssessedLevel ?? "beginner") as FullPlayerProfile["selfAssessedLevel"],
    playingSince: player.playingSince,
    preferredCategories: player.preferredCategories,
    preferredTimes: player.preferredTimes,
    currentRating: player.currentRating ?? MPR_STARTING_RATING,
    peakRating: player.peakRating ?? player.currentRating ?? MPR_STARTING_RATING,
    matchesPlayed,
    validMatchCount,
    wins,
    losses,
    winRate: matchesPlayed > 0 ? Math.round((wins / matchesPlayed) * 100) : 0,
    completionScore: player.completionScore,
    isProfilePublic: true,
    allowInvites: player.allowInvites,
    showRating: true,
    lastSeenAt: player.lastSeenAt ?? null,
    totalExp: player.totalExp ?? 0,
  };
}

export default function PlayersDirectoryClient() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const page = parsePageParam(searchParams.get("page"));
  const search = (searchParams.get("q") ?? "").trim();
  const locationParam = searchParams.get("province");
  const province = locationParam ?? "";
  const city = searchParams.get("city") ?? "";
  const level = searchParams.get("level") ?? "all";
  const sortBy = normalizeSort(searchParams.get("sort"));

  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [players, setPlayers] = useState<FullPlayerProfile[]>([]);
  const [cities, setCities] = useState<CityOption[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [dataPage, setDataPage] = useState(1);
  const [pageSize, setPageSize] = useState(PLAYERS_PAGE_SIZE);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState(search);
  const defaultLocationApplied = useRef(false);
  const [defaultLocationFailed, setDefaultLocationFailed] = useState(false);

  const [isGuestModalOpen, setIsGuestModalOpen] = useState(false);
  const [selectedPlayerForInvite, setSelectedPlayerForInvite] = useState<FullPlayerProfile | null>(null);
  const [invitingPlayerId, setInvitingPlayerId] = useState<string | null>(null);
  const [registerLoading, setRegisterLoading] = useState(false);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);

  useEffect(() => {
    let active = true;
    try {
      const supabase = createClient();
      supabase.auth
        .getUser()
        .then(({ data: { user } }) => {
          if (active) setCurrentUser(user);
        })
        .finally(() => {
          if (active) setAuthReady(true);
        });
    } catch {
      setAuthReady(true);
    }
    return () => {
      active = false;
    };
  }, []);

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

  // Terapkan lokasi bawaan (Sulawesi Selatan / Makassar) sekali saja, setelah
  // daftar kota dari server tersedia. URL ikut diperbarui agar bisa dibagikan.
  useEffect(() => {
    if (!authReady || locationParam !== null || defaultLocationApplied.current) return;

    let active = true;
    fetchPublicPlayerPage({ page: 1, pageSize: PLAYERS_PAGE_SIZE, order: sortBy })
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
  }, [authReady, locationParam, pathname, router, searchParams, sortBy]);

  useEffect(() => {
    if (!authReady) return;
    // Tunggu lokasi bawaan dipasang supaya tidak ada dua permintaan sekaligus.
    if (locationParam === null && !defaultLocationApplied.current && !defaultLocationFailed) return;

    let active = true;

    async function load() {
      setIsLoading(true);
      setLoadError(null);
      try {
        const result = await fetchPublicPlayerPage({
          page,
          pageSize: PLAYERS_PAGE_SIZE,
          order: sortBy,
          search,
          province: province && province !== "all" ? province : undefined,
          cityId: city && city !== "all" ? city : undefined,
          level: level !== "all" ? level : undefined,
          excludeUserId: currentUser?.id,
        });
        if (!active) return;

        setCities(result.cities.map(({ id, name, province: prov }) => ({ id, name, province: prov })));
        setPageSize(result.pageSize);
        setTotal(result.total);
        setTotalPages(result.totalPages);

        // Halaman di luar rentang (mis. ?page=999) dijepit server; samakan URL.
        if (result.page !== page) {
          const params = new URLSearchParams(searchParams.toString());
          if (result.page <= 1) params.delete("page");
          else params.set("page", String(result.page));
          const queryString = params.toString();
          router.replace(queryString ? `${pathname}?${queryString}` : pathname, {
            scroll: false,
          });
          return;
        }

        setDataPage(result.page);
        setPlayers(result.players.map(mapPublicPlayer));
        setIsLoading(false);
      } catch (err) {
        if (!active) return;
        console.error("Error loading players directory:", err);
        setLoadError("Gagal memuat daftar pemain. Coba lagi.");
        setIsLoading(false);
      }
    }

    void load();
    return () => {
      active = false;
    };
  }, [
    authReady,
    page,
    search,
    province,
    city,
    level,
    sortBy,
    currentUser?.id,
    locationParam,
    defaultLocationFailed,
    pathname,
    router,
    searchParams,
  ]);

  // Sinkronkan kotak pencarian saat URL berubah (mis. tombol back browser).
  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  // Ketik pencarian: perbarui URL setelah jeda singkat, lalu kembali ke halaman 1.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (searchInput.trim() === search) return;
      updateParams({ q: searchInput.trim() }, { resetPage: true, push: true });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput, search, updateParams]);

  const provinces = useMemo(() => {
    const set = new Set<string>();
    cities.forEach((c) => {
      if (c.province) set.add(c.province);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [cities]);

  const filteredCities = useMemo(() => {
    if (province === "all" || province === "") return cities;
    return cities.filter((c) => c.province === province);
  }, [cities, province]);

  // Kota yang tidak ada di provinsi terpilih tidak boleh tetap aktif.
  useEffect(() => {
    if (!city || city === "all" || cities.length === 0) return;
    if (!filteredCities.some((c) => c.id === city)) {
      updateParams({ city: "all" }, { resetPage: true });
    }
  }, [filteredCities, city, cities.length, updateParams]);

  const defaultCityId = useMemo(() => findDefaultCity(cities)?.id ?? null, [cities]);

  const hasActiveFilters =
    search !== "" ||
    level !== "all" ||
    province === "all" ||
    (province !== "" && province !== DEFAULT_PROVINCE) ||
    (city !== "" && city !== "all" && city !== defaultCityId);

  const clearFilters = () => {
    updateParams(
      { q: null, province: "all", city: "all", level: null, sort: null },
      { resetPage: true, push: true }
    );
  };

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

  const handleInvitePlayer = (player: FullPlayerProfile) => {
    if (!currentUser) {
      setSelectedPlayerForInvite(player);
      setIsGuestModalOpen(true);
      return;
    }
    setInvitingPlayerId(player.userId);
    router.push(`/matches/new?invite=${player.userId}`);
  };

  const rangeStart = total === 0 ? 0 : (dataPage - 1) * pageSize + 1;
  const rangeEnd = total === 0 ? 0 : rangeStart + players.length - 1;

  return (
    <div className="flex-1 bg-slate-50 py-4 md:py-12">
      <div className="page-shell space-y-4 md:space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3 md:gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-matchpoin-navy bg-white border border-slate-200 px-3 py-1 rounded-full">
              <MapPin className="w-3.5 h-3.5 text-matchpoin-tennis" />
              <span>Direktori Pemain</span>
            </div>
            <h1 className="text-2xl font-extrabold font-heading text-slate-900 tracking-tight sm:text-3xl">
              Cari Sparring
            </h1>
            <p className="text-slate-600 text-xs sm:text-sm max-w-xl leading-relaxed">
              Temukan pemain dengan level sepadan. Ajak sparring atau buat pertandingan terbuka.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Link href="/leaderboard" onClick={() => setLeaderboardLoading(true)}>
              <Button variant="outline" className="gap-2" disabled={leaderboardLoading}>
                {leaderboardLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />}
                Leaderboard
              </Button>
            </Link>
            {!currentUser ? (
              <Link href="/register" onClick={() => setRegisterLoading(true)}>
                <Button variant="tennis" className="text-matchpoin-navy font-bold gap-2" disabled={registerLoading}>
                  {registerLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  Daftar Pemain
                </Button>
              </Link>
            ) : (
              <Link href="/matches/new">
                <Button variant="tennis" className="text-matchpoin-navy font-bold">
                  Buat Pertandingan
                </Button>
              </Link>
            )}
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-sm space-y-3">
          <div className="flex flex-col md:flex-row md:flex-wrap gap-3">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <Input
                type="search"
                placeholder="Cari nama pemain atau kata kunci..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="pl-9 bg-slate-50 border-slate-200 text-sm"
              />
              {searchInput && (
                <button
                  onClick={() => setSearchInput("")}
                  className="absolute right-3 top-3 text-slate-400 hover:text-slate-600"
                  aria-label="Hapus pencarian"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <select
              value={province || "all"}
              onChange={(e) => {
                const value = e.target.value;
                updateParams(
                  { province: value, city: value === "all" ? "all" : null },
                  { resetPage: true, push: true }
                );
              }}
              className="h-10 w-full md:w-48 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis"
              aria-label="Filter provinsi"
            >
              <option value="all">Semua Provinsi</option>
              {provinces.map((prov) => (
                <option key={prov} value={prov}>
                  {prov}
                </option>
              ))}
            </select>

            <select
              value={city || "all"}
              onChange={(e) => {
                updateParams({ city: e.target.value }, { resetPage: true, push: true });
              }}
              className="h-10 w-full md:w-52 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis"
              aria-label="Filter kota/kabupaten"
            >
              <option value="all">Semua Kota/Kabupaten</option>
              {filteredCities.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <select
              value={level}
              onChange={(e) => {
                const value = e.target.value;
                updateParams(
                  { level: value === "all" ? null : value },
                  { resetPage: true, push: true }
                );
              }}
              className="h-10 w-full md:w-40 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis"
              aria-label="Filter level"
            >
              {/* Lima tingkat MPR: Novice 0–1.999, Beginner 2.000–2.999,
                  Intermediate 3.000–3.499, Upper Intermediate 3.500–3.999,
                  Advanced 4.000–4.999. */}
              {RATING_TIER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={(e) => {
                const value = e.target.value as PlayerSort;
                updateParams(
                  { sort: value === "last_active" ? null : value },
                  { resetPage: true, push: true }
                );
              }}
              className="h-10 w-full md:w-44 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis"
              aria-label="Urutkan pemain"
            >
              {(Object.keys(PLAYER_SORT_LABELS) as PlayerSort[]).map((value) => (
                <option key={value} value={value}>
                  Urut: {PLAYER_SORT_LABELS[value]}
                </option>
              ))}
            </select>
          </div>

          {sortBy === "last_active" && !isLoading && !loadError && (
            <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <Clock className="h-3.5 w-3.5 text-slate-400" />
              Diurutkan dari yang paling baru login. Pemain yang belum pernah login ada di
              paling bawah.
            </p>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
            <span className="text-slate-500">
              {total > 0 ? (
                <>
                  Menampilkan <strong>{rangeStart}–{rangeEnd}</strong> dari{" "}
                  <strong>{total}</strong> pemain.
                </>
              ) : (
                <>Tidak ada pemain untuk filter ini.</>
              )}
            </span>
            {hasActiveFilters && (
              <button onClick={clearFilters} className="text-matchpoin-navy font-bold hover:underline">
                Reset Filter
              </button>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, idx) => (
              <PlayerCardSkeleton key={idx} />
            ))}
          </div>
        ) : loadError ? (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {loadError}
          </div>
        ) : players.length > 0 ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {players.map((player) => (
                <PlayerCard
                  key={player.userId}
                  player={player}
                  onChallenge={handleInvitePlayer}
                  isChallenging={invitingPlayerId === player.userId}
                />
              ))}
            </div>
            <Pagination page={dataPage} totalPages={totalPages} hrefForPage={hrefForPage} />
          </>
        ) : (
          <EmptyState
            icon={Users}
            title="Tidak Ada Pemain Ditemukan"
            description={
              hasActiveFilters
                ? "Tidak ada pemain yang cocok dengan filter ini. Coba ubah filter pencarian."
                : "Belum ada pemain publik. Jadilah yang pertama bergabung!"
            }
            action={
              hasActiveFilters ? (
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  Reset Filter
                </Button>
              ) : (
                <Link href="/register">
                  <Button variant="tennis" size="sm" className="text-matchpoin-navy font-bold">
                    Daftar Pemain
                  </Button>
                </Link>
              )
            }
          />
        )}

        {!currentUser && (
          <div className="bg-matchpoin-navy rounded-2xl p-6 text-white flex flex-col sm:flex-row items-center justify-between gap-4 shadow-md">
            <div className="space-y-1 text-center sm:text-left">
              <h3 className="text-base font-bold font-heading">Ingin mengajak pemain sparring?</h3>
              <p className="text-xs text-slate-300 max-w-lg leading-relaxed">
                Buat akun gratis untuk mengirim ajakan sparring, membuat pertandingan terbuka, dan meningkatkan MPR (MatchPoin Rating).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Link href="/login">
                <Button variant="outline" size="sm" className="border-white/30 text-white bg-transparent hover:bg-white/10 text-xs">
                  Masuk
                </Button>
              </Link>
              <Link href="/register">
                <Button variant="tennis" size="sm" className="text-matchpoin-navy font-bold text-xs">
                  Daftar
                </Button>
              </Link>
            </div>
          </div>
        )}
      </div>

      <GuestModal
        isOpen={isGuestModalOpen}
        onClose={() => {
          setIsGuestModalOpen(false);
          setSelectedPlayerForInvite(null);
        }}
        title="Masuk untuk Mengajak Sparring"
        description={
          selectedPlayerForInvite
            ? `Untuk mengajak ${formatPlayerName(
                selectedPlayerForInvite.displayName,
                selectedPlayerForInvite.currentRating
              )} sparring, silakan masuk atau daftarkan akun MATCHPOIN.`
            : "Aktivitas mengirim ajakan sparring memerlukan akun MATCHPOIN."
        }
        actionText="Masuk"
        redirectTo={`/players/${selectedPlayerForInvite?.userId || ""}`}
      />
    </div>
  );
}