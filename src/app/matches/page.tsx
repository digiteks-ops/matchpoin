import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getOpenMatches, type OpenMatchDetail } from "@/lib/services/match-service";
import {
  getRecentMatchActivity,
  type MatchActivityEntry,
} from "@/lib/services/match-activity-service";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PlayerName } from "@/components/players/player-name";
import { MatchBrowser, type MatchListItem } from "@/components/matches/match-browser";
import {
  Activity,
  AlertCircle,
  Calendar,
  ChevronDown,
  List,
  MapPin,
  Plus,
  Trophy,
} from "lucide-react";
import { formatIndonesianDate, todayInPlatformTimeZone } from "@/lib/utils";
import { ERROR_LOAD, logError } from "@/lib/errors";
import { matchListEndDate } from "@/lib/matches/schedule-window-core.mjs";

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
  searchParams?: {
    date?: string;
    city?: string;
    sport?: string;
    minRating?: string;
    maxRating?: string;
    includeFull?: string;
  };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const today = todayInPlatformTimeZone();
  // Pemilih hari selalu mulai hari ini; server memuat seluruh jendela 17 hari
  // (hari ini + 16) supaya chip yang muat di layar lebar selalu punya data.
  const endDate = matchListEndDate(today) ?? today;

  const initialDate =
    typeof searchParams?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(searchParams.date)
      ? searchParams.date
      : null;
  const initialCity =
    typeof searchParams?.city === "string" && searchParams.city.trim()
      ? searchParams.city.trim()
      : null;
  const initialSport = searchParams?.sport === "all" ? "all" : "tennis";

  const filterMin = Number(searchParams?.minRating ?? "");
  const filterMax = Number(searchParams?.maxRating ?? "");
  const minRating = Number.isFinite(filterMin) && filterMin > 0 ? filterMin : 0;
  const maxRating = Number.isFinite(filterMax) && filterMax > 0 ? filterMax : 0;
  // Filter eksplisit "tampilkan yang penuh": hanya aktif bila parameter ada dan
  // bernilai "1"/"true". Secara default pertandingan penuh tidak ditampilkan.
  const includeFull =
    searchParams?.includeFull === "1" || searchParams?.includeFull === "true";
  const hasFilter = Boolean(minRating > 0 || maxRating > 0 || includeFull);

  const [openResult, activityResult] = await Promise.allSettled([
    getOpenMatches(200, {
      endDate,
      minRating: minRating > 0 ? minRating : null,
      maxRating: maxRating > 0 ? maxRating : null,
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

  // Kirim hanya field kartu ke komponen klien; susunan peserta lengkap tidak
  // diperlukan untuk daftar dan akan memperbesar payload RSC.
  const matchItems: MatchListItem[] = matches.map((match) => ({
    id: match.id,
    title: match.title,
    matchDate: match.matchDate,
    startTime: match.startTime,
    category: match.category,
    minRating: match.minRating,
    maxRating: match.maxRating,
    currentPlayers: match.currentPlayers,
    maxPlayers: match.maxPlayers,
    courtName: match.courtName,
    cityName: match.cityName ?? null,
    organizerName: match.organizerName,
    organizerAvatarUrl: match.organizerAvatarUrl ?? null,
    communityName: match.communityName ?? null,
    communityLogoUrl: match.communityLogoUrl ?? null,
  }));

  let activity: MatchActivityEntry[] = [];
  let activityError: string | null = null;
  if (activityResult.status === "fulfilled") {
    activity = activityResult.value;
  } else {
    logError("matches.activity.page", activityResult.reason);
    activityError = ERROR_LOAD;
  }

  return (
    <div className="flex-1 bg-court py-4 md:py-12">
      <div className="page-shell space-y-4 md:space-y-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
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

        {loadError ? (
          <div className="p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3 text-xs text-red-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{loadError}</span>
          </div>
        ) : (
          <MatchBrowser
            matches={matchItems}
            today={today}
            initialDate={initialDate}
            initialCity={initialCity}
            initialSport={initialSport}
            isSignedIn={Boolean(user)}
            minRating={minRating}
            maxRating={maxRating}
            includeFull={includeFull}
            hasFilter={hasFilter}
          />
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
