import Link from "next/link";
import Image from "next/image";
import { createClient } from "@/lib/supabase/server";
import { getOpenMatches, type OpenMatchDetail } from "@/lib/services/match-service";
import {
  getRecentMatchActivity,
  type MatchActivityEntry,
} from "@/lib/services/match-activity-service";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CommunityLogo } from "@/components/community/community-logo";
import { PlayerName } from "@/components/players/player-name";
import { EmptyState } from "@/components/ui/empty-state";
import { Activity, Calendar, MapPin, Plus, Trophy, Users, AlertCircle, List, Filter, ChevronDown } from "lucide-react";
import { formatIndonesianDate, formatIndonesianTime } from "@/lib/utils";
import { MatchDateAwareWrapper } from "@/components/matches/match-date-wrapper";
import { ERROR_LOAD, logError } from "@/lib/errors";
import { ratingRangeLabel } from "@/lib/matches/challenge-core.mjs";

export const dynamic = "force-dynamic";

/**
 * Papan skor host vs lawan untuk satu pertandingan selesai.
 *
 * Kedua baris memakai template grid yang sama dan kolom skor selebar tetap di
 * kanan, jadi nama pemain selalu mulai di sumbu yang sama dan angka host/lawan
 * rata pada satu garis. Pemenang ditandai warna, ketebalan, dan ikon sekaligus
 * (ikon selalu memesan ruang walau tak terlihat), sehingga penanda pemenang
 * tidak menggeser isi baris.
 */
function ActivityScoreLine({
  entry,
  team,
}: {
  entry: MatchActivityEntry;
  team: 1 | 2;
}) {
  const side = entry.teams[team === 1 ? 0 : 1];
  const hasScore = side.score !== null;

  return (
    <div
      className={`grid grid-cols-[2.5rem_minmax(0,1fr)_2rem] items-center gap-x-2 px-3 py-2.5 ${
        side.isWinner ? "bg-emerald-50" : "bg-paper"
      }`}
    >
      <span
        className={`text-[10px] font-bold uppercase tracking-wide ${
          side.isWinner ? "text-emerald-700" : "text-slate-400"
        }`}
      >
        {team === 1 ? "Host" : "Lawan"}
      </span>
      <span className="flex min-w-0 items-center gap-1">
        <Trophy
          aria-hidden
          className={`h-3.5 w-3.5 shrink-0 ${side.isWinner ? "text-emerald-600" : "invisible"}`}
        />
        <span
          className={`min-w-0 truncate text-xs leading-5 ${
            side.isWinner ? "font-bold text-emerald-900" : "font-medium text-slate-700"
          }`}
        >
          {side.players.length > 0
            ? side.players.map((player, index) => (
                <span key={player.userId}>
                  {index > 0 ? " & " : null}
                  <PlayerName name={player.name} rating={player.rating} />
                </span>
              ))
            : "Pemain belum tercatat"}
        </span>
      </span>
      <span
        className={`stat-num text-right text-sm leading-5 ${
          !hasScore ? "text-slate-300" : side.isWinner ? "text-emerald-700" : "text-ink"
        }`}
      >
        {hasScore ? side.score : "–"}
      </span>
    </div>
  );
}

export default async function MatchesPage({
  searchParams,
}: {
  searchParams?: { date?: string; minRating?: string; maxRating?: string; includeFull?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const filterDate =
    typeof searchParams?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date)
      ? searchParams.date
      : null;
  const filterMin = Number(searchParams?.minRating ?? "");
  const filterMax = Number(searchParams?.maxRating ?? "");
  // Filter eksplisit "tampilkan yang penuh": hanya aktif bila parameter ada dan
  // bernilai "1"/"true". Secara default pertandingan penuh tidak ditampilkan.
  const includeFull =
    searchParams?.includeFull === "1" || searchParams?.includeFull === "true";
  const hasFilter = Boolean(
    filterDate ||
      (Number.isFinite(filterMin) && filterMin > 0) ||
      (Number.isFinite(filterMax) && filterMax > 0) ||
      includeFull
  );

  const [openResult, activityResult] = await Promise.allSettled([
    getOpenMatches(50, {
      date: filterDate,
      minRating: Number.isFinite(filterMin) && filterMin > 0 ? filterMin : null,
      maxRating: Number.isFinite(filterMax) && filterMax > 0 ? filterMax : null,
      includeFull,
    }),
    getRecentMatchActivity(8),
  ]);

  let matches: OpenMatchDetail[] = [];
  let loadError: string | null = null;
  if (openResult.status === "fulfilled") {
    matches = openResult.value;
  } else {
    logError("matches.list", openResult.reason);
    loadError = ERROR_LOAD;
  }

  let activity: MatchActivityEntry[] = [];
  let activityError: string | null = null;
  if (activityResult.status === "fulfilled") {
    activity = activityResult.value;
  } else {
    logError("matches.activity.page", activityResult.reason);
    activityError = ERROR_LOAD;
  }

  return (
    <div className="flex-1 bg-court py-8 md:py-12">
      <div className="page-shell space-y-8">
        <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 font-display text-xs font-semibold uppercase tracking-[0.14em] text-ink bg-paper border border-line px-3 py-1 rounded-full">
              <Calendar className="w-3.5 h-3.5 text-matchpoin-tennis" />
              <span>Daftar Pertandingan</span>
            </div>
            <h1 className="font-heading text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">Pertandingan</h1>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500 sm:text-sm">
              Temukan sparring atau buka slot untuk pemain lain. Pemain biasa juga dapat membuat
              open match atau mengajak sparring pemain lain.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {user && (
              <Link href="/matches/mine">
                <Button variant="outline" className="gap-2 text-xs">
                  <List className="w-4 h-4" />
                  Pertandingan Saya
                </Button>
              </Link>
            )}
            {user ? (
              <Link href="/matches/new">
                <Button variant="tennis" className="text-matchpoin-navy font-bold gap-2">
                  <Plus className="w-4 h-4" />
                  Buat Pertandingan
                </Button>
              </Link>
            ) : (
              <Link href="/login?redirectTo=/matches/new">
                <Button variant="tennis" className="text-matchpoin-navy font-bold">
                  Masuk untuk Membuat
                </Button>
              </Link>
            )}
          </div>
        </div>

        {/* Filter dilipat di mobile supaya kartu pertandingan pertama langsung
            terlihat, dan selalu terbuka di layar lebar. */}
        <details className="group rounded-xl border border-line bg-paper sm:hidden" open={hasFilter}>
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs font-bold text-slate-700 [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <Filter className="h-3.5 w-3.5 text-matchpoin-tennis" />
              Filter Pertandingan
            </span>
            <span className="flex items-center gap-1.5">
              {hasFilter && (
                <span className="rounded-full bg-ball/20 px-2 py-0.5 text-[10px] font-bold text-ink">
                  Aktif
                </span>
              )}
              <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
            </span>
          </summary>
          <FilterForm
            filterDate={filterDate}
            filterMin={filterMin}
            filterMax={filterMax}
            includeFull={includeFull}
            hasFilter={hasFilter}
            className="grid gap-3 border-t border-slate-100 p-4"
          />
        </details>

        <div className="hidden sm:block">
          <FilterForm
            filterDate={filterDate}
            filterMin={filterMin}
            filterMax={filterMax}
            includeFull={includeFull}
            hasFilter={hasFilter}
            className="grid gap-3 rounded-xl border border-line bg-paper p-4 sm:grid-cols-4 sm:items-end"
          />
        </div>

        {loadError && (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{loadError}</span>
          </div>
        )}

        {!loadError && matches.length === 0 ? (
          <EmptyState
            icon={Calendar}
            title="Belum Ada Slot Pertandingan"
            description="Jadilah yang pertama membuat slot pertandingan dan undang pemain lain di Makassar."
            action={
              user ? (
                <Link href="/matches/new">
                  <Button variant="tennis" size="sm" className="text-matchpoin-navy font-bold">
                    Buat Pertandingan
                  </Button>
                </Link>
              ) : (
                <Link href="/register">
                  <Button variant="tennis" size="sm" className="text-matchpoin-navy font-bold">
                    Daftar Pemain
                  </Button>
                </Link>
              )
            }
          />
        ) : (
          <MatchDateAwareWrapper
            matchDates={matches.map((m) => m.matchDate)}
            hasDateFilter={Boolean(filterDate)}
          >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {matches.map((match) => {
              const isFull = match.currentPlayers >= match.maxPlayers;
              return (
                <Link
                  key={match.id}
                  href={`/matches/${match.id}`}
                  data-match-date={match.matchDate}
                  className="group flex h-full min-w-0 flex-col rounded-xl border border-line bg-paper p-5 transition-colors hover:border-ink/30"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate font-heading text-base font-bold text-slate-900 sm:text-lg">{match.title}</h2>
                      <p className="mt-1 text-xs text-slate-500">{match.categoryLabel}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge variant={isFull ? "secondary" : "tennis"} className="text-[10px]">
                        {isFull ? "Penuh" : "Terbuka"}
                      </Badge>
                      <Badge variant="outline" className="text-[9px] text-slate-500">
                        {ratingRangeLabel(match.minRating, match.maxRating)}
                      </Badge>
                    </div>
                  </div>

                  <div className="mt-4 space-y-2 text-xs text-slate-600">
                    <div className="flex items-start gap-2">
                      <Calendar className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="min-w-0">
                        <span className="capitalize">{formatIndonesianDate(match.matchDate, { weekday: "short", day: "numeric", month: "short" })}</span>
                        <span className="mx-1.5 text-slate-300">•</span>
                        <span className="whitespace-nowrap">{formatIndonesianTime(`1970-01-01T${match.startTime}+08:00`)} WITA</span>
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="line-clamp-2">{match.courtName}</span>
                    </div>
                  </div>

                  {/* Di mobile pemain & host ditumpuk agar nama host tidak
                      terpotong; di layar lebar tetap satu baris. */}
                  <div className="mt-auto flex flex-col gap-2 border-t border-slate-100 pt-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:pt-4">
                    <span className="flex min-w-0 items-center gap-1.5 whitespace-nowrap text-slate-500 sm:shrink-0">
                      <Users className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <strong className="text-slate-800">{match.currentPlayers}</strong>/{match.maxPlayers} pemain
                      {match.availableSlots > 0 && (
                        <span className="text-[10px] font-semibold text-emerald-700">({match.availableSlots} tersedia)</span>
                      )}
                    </span>
                    <span className="flex min-w-0 items-center gap-1.5 text-slate-600 sm:justify-end sm:text-right">
                      {match.communityLogoUrl ? (
                        <CommunityLogo
                          src={match.communityLogoUrl}
                          name={match.communityName ?? match.organizerName}
                          size="xs"
                          className="h-5 w-5 rounded-full"
                        />
                      ) : match.organizerAvatarUrl ? (
                        <Image
                          src={match.organizerAvatarUrl}
                          alt={match.organizerName}
                          width={20}
                          height={20}
                          className="h-5 w-5 shrink-0 rounded-full object-cover"
                        />
                      ) : (
                        <CommunityLogo
                          name={match.organizerName}
                          size="xs"
                          className="h-5 w-5 rounded-full"
                        />
                      )}
                      <span className="truncate"><span className="text-slate-400">Host:</span> <strong className="text-slate-800"><PlayerName name={match.organizerName} rating={match.organizerRating} /></strong></span>
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
          </MatchDateAwareWrapper>
        )}

        <details className="group space-y-4">
          <summary className="flex cursor-pointer list-none items-center gap-2 font-heading text-xl font-extrabold tracking-tight text-slate-900 [&::-webkit-details-marker]:hidden">
            <Activity className="h-5 w-5 text-matchpoin-tennis" />
            <span>Aktivitas Pertandingan Terbaru</span>
            <ChevronDown className="ml-auto h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
          </summary>

          {activityError && (
            <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{activityError}</span>
            </div>
          )}

          {!activityError && activity.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
              Belum ada pertandingan selesai. Aktivitas akan muncul di sini setelah hasil
              pertandingan dikonfirmasi.
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {activity.map((entry) => (
                <Link
                  key={entry.id}
                  href={`/matches/${entry.id}`}
                  className="group flex h-full min-w-0 flex-col rounded-xl border border-line bg-paper p-4 transition-colors hover:border-ink/30"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-heading text-sm font-bold text-slate-900">
                        {entry.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-500">{entry.categoryLabel}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge
                        variant={entry.resultStatus === "confirmed" ? "success" : "secondary"}
                        className="text-[10px]"
                      >
                        {entry.resultStatus === "confirmed"
                          ? "Selesai"
                          : entry.resultStatus === "under_review"
                          ? "Ditinjau"
                          : entry.resultStatus === "rejected"
                          ? "Ditolak"
                          : "Menunggu konfirmasi"}
                      </Badge>
                    </div>
                  </div>

                  <div className="mt-3 divide-y divide-slate-100 overflow-hidden rounded-xl border border-line">
                    <ActivityScoreLine entry={entry} team={1} />
                    <div
                      aria-hidden
                      className="grid grid-cols-[2.5rem_minmax(0,1fr)_2rem] items-center gap-x-2 bg-paper px-3 py-1"
                    >
                      <span />
                      <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                        <span className="h-px flex-1 bg-slate-200" />
                        vs
                        <span className="h-px flex-1 bg-slate-200" />
                      </span>
                      <span />
                    </div>
                    <ActivityScoreLine entry={entry} team={2} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-100 pt-3 text-[11px] text-slate-500">
                    <span className="flex items-center gap-1">
                      <Calendar className="h-3 w-3 text-slate-400" />
                      {formatIndonesianDate(entry.matchDate, {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </span>
                    <span className="flex items-center gap-1">
                      <MapPin className="h-3 w-3 text-slate-400" />
                      <span className="truncate">{entry.courtName}</span>
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </details>
      </div>
    </div>
  );
}
function FilterForm({
  filterDate,
  filterMin,
  filterMax,
  includeFull,
  hasFilter,
  className,
}: {
  filterDate: string | null;
  filterMin: number;
  filterMax: number;
  includeFull: boolean;
  hasFilter: boolean;
  className?: string;
}) {
  return (
    <form method="GET" className={className}>
      <div className="space-y-1.5">
        <Label htmlFor="date" className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          Tanggal
        </Label>
        <Input
          id="date"
          name="date"
          type="date"
          defaultValue={filterDate ?? ""}
          className="h-10"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="minRating" className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          MPR Minimal
        </Label>
        <Input
          id="minRating"
          name="minRating"
          type="number"
          min={0}
          placeholder="Contoh: 1000"
          defaultValue={Number.isFinite(filterMin) && filterMin > 0 ? String(filterMin) : ""}
          className="h-10"
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="maxRating" className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
          MPR Maksimal
        </Label>
        <Input
          id="maxRating"
          name="maxRating"
          type="number"
          min={0}
          placeholder="Contoh: 1400"
          defaultValue={Number.isFinite(filterMax) && filterMax > 0 ? String(filterMax) : ""}
          className="h-10"
        />
      </div>
      <div className="flex items-center">
        <label
          htmlFor="includeFull"
          className="flex cursor-pointer items-center gap-2 text-[11px] font-semibold text-slate-600"
        >
          <input
            id="includeFull"
            name="includeFull"
            type="checkbox"
            value="1"
            defaultChecked={includeFull}
            className="h-4 w-4 rounded border-line text-matchpoin-tennis focus:ring-matchpoin-tennis"
          />
          Tampilkan yang penuh
        </label>
      </div>
      <div className="flex gap-2 sm:col-span-4">
        <Button type="submit" variant="tennis" size="sm" className="w-full text-matchpoin-navy font-bold">
          Terapkan
        </Button>
        {hasFilter && (
          <Link href="/matches" className="w-full">
            <Button type="button" variant="outline" size="sm" className="w-full">
              Reset
            </Button>
          </Link>
        )}
      </div>
    </form>
  );
}
