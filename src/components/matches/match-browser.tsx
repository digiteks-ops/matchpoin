"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ChevronDown,
  CircleDot,
  MapPin,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CommunityLogo } from "@/components/community/community-logo";
import { MatchAdvancedFilter } from "@/components/matches/match-advanced-filter";
import { cn } from "@/lib/utils";
import type { MatchCategory } from "@/lib/matches/constants";
import {
  MATCH_LIST_WINDOW_DAYS,
  buildDateStrip,
} from "@/lib/matches/schedule-window-core.mjs";
import {
  categoryLabel,
  clockLabel,
  ratingRangeLabel,
} from "@/lib/matches/home-schedule-core.mjs";

const SPORT_OPTIONS = [
  { value: "tennis", label: "Tenis" },
  { value: "all", label: "Semua" },
] as const;

const ALL_CITIES = "all";

/** Lebar minimum satu chip tanggal (px) agar label hari tetap terbaca. */
const CHIP_MIN_WIDTH = 52;
/** Jarak antar chip (px); disamakan dengan `gap-2` pada grid. */
const CHIP_GAP = 8;
/** Jumlah chip minimum yang tetap muat di layar sempit. */
const MIN_STRIP_DAYS = 4;
/** Jumlah chip awal saat lebar layar belum terukur (render server). */
const DEFAULT_STRIP_DAYS = 13;
/** Batas atas chip: seluruh jendela hari yang dimuat server. */
const MAX_STRIP_DAYS = MATCH_LIST_WINDOW_DAYS;

/**
 * Data ringkas satu kartu pertandingan. Server hanya mengirim field yang
 * tampil di daftar, bukan seluruh susunan peserta, supaya payload tetap kecil.
 */
export interface MatchListItem {
  id: string;
  title: string;
  matchDate: string;
  startTime: string;
  category: MatchCategory;
  minRating: number;
  maxRating: number;
  currentPlayers: number;
  maxPlayers: number;
  courtName: string;
  cityName: string | null;
  organizerName: string;
  organizerAvatarUrl: string | null;
  communityName: string | null;
  communityLogoUrl: string | null;
}

interface MatchBrowserProps {
  matches: MatchListItem[];
  /** Hari ini (YYYY-MM-DD) menurut zona waktu platform, dihitung di server. */
  today: string;
  initialDate: string | null;
  initialCity: string | null;
  initialSport: string | null;
  isSignedIn: boolean;
  minRating: number;
  maxRating: number;
  includeFull: boolean;
  hasFilter: boolean;
}

interface TimeGroup {
  time: string;
  matches: MatchListItem[];
}

/** Olahraga laga. Semua laga saat ini tenis; field ini siap untuk olahraga lain. */
function matchSport(match: MatchListItem): string {
  return (match as MatchListItem & { sport?: string | null }).sport ?? "tennis";
}

function groupByStartTime(matches: MatchListItem[]): TimeGroup[] {
  const groups = new Map<string, MatchListItem[]>();
  for (const match of matches) {
    const key = match.startTime.slice(0, 5);
    const bucket = groups.get(key);
    if (bucket) {
      bucket.push(match);
    } else {
      groups.set(key, [match]);
    }
  }
  return Array.from(groups.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([time, items]) => ({ time, matches: items }));
}

/**
 * Daftar pertandingan dengan pemilih lokasi, olahraga, dan hari.
 *
 * Semua penyaringan tanggal/kota/olahraga dilakukan di klien supaya pindah
 * hari terasa instan. Server sudah membatasi data ke jendela hari ini + 16
 * hari, jadi tidak ada laga di luar pemilih yang ikut terunduh.
 */
export function MatchBrowser({
  matches,
  today,
  initialDate,
  initialCity,
  initialSport,
  isSignedIn,
  minRating,
  maxRating,
  includeFull,
  hasFilter,
}: MatchBrowserProps) {
  const stripRef = useRef<HTMLDivElement | null>(null);
  // Lebar baris chip. Dari angka ini jumlah chip yang muat dihitung supaya
  // barisnya rata sampai tepi kanan.
  const [stripWidth, setStripWidth] = useState(0);
  // Seluruh jendela hari yang dimuat server.
  const windowDates = useMemo(
    () => buildDateStrip(today, { days: MAX_STRIP_DAYS }),
    [today]
  );
  const [selectedDate, setSelectedDate] = useState(() =>
    initialDate && windowDates.some((option) => option.date === initialDate)
      ? initialDate
      : today
  );
  const [selectedCity, setSelectedCity] = useState(initialCity ?? ALL_CITIES);
  const [selectedSport, setSelectedSport] = useState(initialSport ?? "tennis");
  // Buka panel filter lanjutan bila filter MPR/penuh sedang aktif.
  const [showAdvanced, setShowAdvanced] = useState(hasFilter);

  useEffect(() => {
    const element = stripRef.current;
    if (!element) return;

    const measure = () => setStripWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fullStripWidth = MAX_STRIP_DAYS * CHIP_MIN_WIDTH + (MAX_STRIP_DAYS - 1) * CHIP_GAP;
  // Saat jendela tidak muat, baris menjadi carousel ber-snap: chip yang tampil
  // tetap tepat mengisi lebar, sisanya dicapai dengan menggeser.
  const paging = stripWidth > 0 && stripWidth < fullStripWidth;
  const visibleChips =
    stripWidth <= 0
      ? DEFAULT_STRIP_DAYS
      : Math.min(
          MAX_STRIP_DAYS,
          Math.max(
            MIN_STRIP_DAYS,
            Math.floor((stripWidth + CHIP_GAP) / (CHIP_MIN_WIDTH + CHIP_GAP))
          )
        );
  const chipWidth = paging
    ? (stripWidth - (visibleChips - 1) * CHIP_GAP) / visibleChips
    : null;

  // Saat halaman dibuka dengan tanggal jauh, geser strip agar chip terpilih
  // terlihat tanpa mengubah halaman.
  useEffect(() => {
    if (!paging) return;
    const element = stripRef.current;
    const chip = element?.querySelector<HTMLElement>(`[data-date="${selectedDate}"]`);
    chip?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [paging, selectedDate, visibleChips]);

  const cityOptions = useMemo(() => {
    const cities = new Set<string>();
    for (const match of matches) {
      const city = match.cityName?.trim();
      if (city) cities.add(city);
    }
    if (initialCity && initialCity !== ALL_CITIES) cities.add(initialCity);
    return Array.from(cities).sort((left, right) => left.localeCompare(right, "id"));
  }, [matches, initialCity]);

  const visibleMatches = useMemo(
    () =>
      matches.filter((match) => {
        if (match.matchDate !== selectedDate) return false;
        if (selectedCity !== ALL_CITIES && match.cityName !== selectedCity) return false;
        if (selectedSport !== "all" && matchSport(match) !== selectedSport) return false;
        return true;
      }),
    [matches, selectedDate, selectedCity, selectedSport]
  );

  const groups = useMemo(() => groupByStartTime(visibleMatches), [visibleMatches]);

  // Simpan pilihan di URL tanpa memuat ulang halaman, sehingga refresh dan
  // filter MPR tetap membawa tanggal/kota/olahraga yang sama.
  function syncUrl(next: { date?: string; city?: string; sport?: string }) {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    const values = {
      date: next.date ?? selectedDate,
      city: next.city ?? selectedCity,
      sport: next.sport ?? selectedSport,
    };
    if (values.date === today) url.searchParams.delete("date");
    else url.searchParams.set("date", values.date);

    if (values.city === ALL_CITIES) url.searchParams.delete("city");
    else url.searchParams.set("city", values.city);

    if (values.sport === "tennis") url.searchParams.delete("sport");
    else url.searchParams.set("sport", values.sport);

    window.history.replaceState(null, "", url.toString());
  }

  function selectDate(date: string) {
    setSelectedDate(date);
    syncUrl({ date });
  }

  function selectCity(city: string) {
    setSelectedCity(city);
    syncUrl({ city });
  }

  function selectSport(sport: string) {
    setSelectedSport(sport);
    syncUrl({ sport });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <MapPin
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-matchpoin-navy"
          />
          <select
            aria-label="Filter lokasi"
            value={selectedCity}
            onChange={(event) => selectCity(event.target.value)}
            className="h-10 w-full appearance-none truncate rounded-full border border-line bg-paper pl-9 pr-8 text-xs font-bold text-ink outline-none transition-colors focus:border-matchpoin-navy"
          >
            <option value={ALL_CITIES}>Semua Lokasi</option>
            {cityOptions.map((city) => (
              <option key={city} value={city}>
                {city}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
        </div>

        <div className="relative w-32 shrink-0">
          <CircleDot
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-matchpoin-navy"
          />
          <select
            aria-label="Filter olahraga"
            value={selectedSport}
            onChange={(event) => selectSport(event.target.value)}
            className="h-10 w-full appearance-none rounded-full border border-line bg-paper pl-9 pr-8 text-xs font-bold text-ink outline-none transition-colors focus:border-matchpoin-navy"
          >
            {SPORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          <ChevronDown
            aria-hidden
            className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
          />
        </div>
      </div>

      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={() => setShowAdvanced((current) => !current)}
          aria-expanded={showAdvanced}
          aria-label="Filter lanjutan"
          className={cn(
            "flex w-10 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border transition-colors",
            showAdvanced || hasFilter
              ? "border-ink bg-ink text-white"
              : "border-line bg-paper text-ink hover:border-ink/30"
          )}
        >
          <SlidersHorizontal aria-hidden className="h-4 w-4" />
          {hasFilter && <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-ball" />}
        </button>

        <div
          ref={stripRef}
          className={cn(
            "grid flex-1 gap-2",
            paging &&
              "snap-x snap-mandatory overflow-x-auto pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          )}
          style={{
            gridTemplateColumns: paging
              ? `repeat(${MAX_STRIP_DAYS}, ${chipWidth}px)`
              : `repeat(${MAX_STRIP_DAYS}, minmax(0, 1fr))`,
          }}
          role="group"
          aria-label="Pilih tanggal pertandingan"
        >
          {windowDates.map((option) => {
            const isSelected = option.date === selectedDate;
            return (
              <button
                key={option.date}
                type="button"
                data-date={option.date}
                onClick={() => selectDate(option.date)}
                aria-pressed={isSelected}
                aria-label={`${option.weekday}, ${option.day} ${option.month}${option.isToday ? " (hari ini)" : ""}`}
                className={cn(
                  "flex min-w-0 snap-start flex-col items-center justify-center rounded-xl border px-1 py-2 transition-colors",
                  isSelected
                    ? "border-transparent bg-ball text-ink shadow-sm"
                    : "border-line bg-paper text-slate-600 hover:border-ink/30"
                )}
              >
                <span className="text-[10px] font-bold uppercase tracking-wide">
                  {option.weekday}
                </span>
                <span className="font-heading text-lg font-extrabold leading-tight">
                  {option.day}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {showAdvanced && (
        <MatchAdvancedFilter
          date={selectedDate}
          city={selectedCity}
          sport={selectedSport}
          minRating={minRating}
          maxRating={maxRating}
          includeFull={includeFull}
          hasFilter={hasFilter}
        />
      )}

      {groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-paper p-6 text-center">
          <p className="text-sm font-bold text-ink">Belum ada pertandingan pada tanggal ini.</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">
            Pilih tanggal lain di atas, atau buat pertandingan baru untuk membuka slot.
          </p>
          <div className="mt-3 flex justify-center">
            {isSignedIn ? (
              <Link href="/matches/new">
                <Button variant="tennis" size="sm" className="gap-1.5 font-bold text-matchpoin-navy">
                  <Plus className="h-3.5 w-3.5" aria-hidden />
                  Buat Pertandingan
                </Button>
              </Link>
            ) : (
              <Link href="/login?redirectTo=/matches/new">
                <Button variant="tennis" size="sm" className="font-bold text-matchpoin-navy">
                  Masuk untuk Membuat
                </Button>
              </Link>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map((group) => (
            <section key={group.time} className="space-y-2">
              <h2 className="flex items-center gap-2 px-1 text-xs font-bold text-slate-700">
                <span className="stat-num text-sm text-ink">
                  {clockLabel(group.time) ?? group.time}
                </span>
                <span aria-hidden className="h-3 w-px bg-slate-300" />
                <span className="font-semibold text-slate-500">
                  {group.matches.length} laga
                </span>
              </h2>

              <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-line bg-paper">
                {group.matches.map((match) => (
                  <MatchCard key={match.id} match={match} />
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function MatchCard({ match }: { match: MatchListItem }) {
  const isFull = match.currentPlayers >= match.maxPlayers;
  const organizerName = match.organizerName?.trim() || "Penyelenggara";
  const communityName = match.communityName?.trim() || null;
  // Komunitas tetap jadi identitas utama; nama host ditambahkan agar peserta
  // tahu siapa yang membuka slot. Laga perorangan hanya menampilkan nama host.
  const hostLabel = communityName ? `${communityName} · ${organizerName}` : organizerName;
  const avatarName = communityName ?? organizerName;

  return (
    <Link
      href={`/matches/${match.id}`}
      data-match-date={match.matchDate}
      className="group flex items-start gap-2.5 p-3 transition-colors hover:bg-court/50 sm:gap-3 sm:p-4"
    >
      <div className="shrink-0 pt-0.5">
        {match.communityLogoUrl ? (
          <CommunityLogo
            src={match.communityLogoUrl}
            name={avatarName}
            size="sm"
            className="h-8 w-8 rounded-full sm:h-9 sm:w-9"
          />
        ) : match.organizerAvatarUrl ? (
          <Image
            src={match.organizerAvatarUrl}
            alt={avatarName}
            width={32}
            height={32}
            className="h-8 w-8 rounded-full border border-slate-200 object-cover sm:h-9 sm:w-9"
          />
        ) : (
          <CommunityLogo name={avatarName} size="sm" className="h-8 w-8 rounded-full sm:h-9 sm:w-9" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {hostLabel}
        </p>
        <h3 className="mt-0.5 truncate font-heading text-sm font-bold leading-snug text-ink sm:text-base">
          {match.title}
        </h3>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 sm:mt-2 sm:gap-y-1.5">
          <span className="inline-flex items-center rounded-full bg-court px-2.5 py-0.5 text-[11px] font-semibold text-ink">
            {categoryLabel(match.category)}
          </span>
          <span className="inline-flex min-w-0 items-center gap-1 text-xs text-slate-600">
            <MapPin aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="truncate">{match.courtName}</span>
          </span>
        </div>

        <p className="mt-1.5 text-[11px] font-medium text-slate-500">
          {ratingRangeLabel(match.minRating, match.maxRating)}
        </p>
      </div>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <span
          title="Tenis"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-line text-matchpoin-navy"
        >
          <CircleDot aria-hidden className="h-4 w-4" />
        </span>
        <Badge
          variant={isFull ? "secondary" : "tennis"}
          className="stat-num min-w-[2.5rem] justify-center text-[10px]"
        >
          {match.currentPlayers}/{match.maxPlayers}
        </Badge>
        {match.cityName && (
          <span className="max-w-[5rem] truncate text-[10px] font-medium text-slate-500">
            {match.cityName}
          </span>
        )}
      </div>
    </Link>
  );
}
