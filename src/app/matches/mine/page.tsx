import Link from "next/link";
import Image from "next/image";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyMatches, type OpenMatchDetail } from "@/lib/services/match-service";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { CommunityLogo } from "@/components/community/community-logo";
import { PlayerName } from "@/components/players/player-name";
import { ArrowLeft, Calendar, ChevronDown, Clock, MapPin, Plus, Trophy, Users } from "lucide-react";
import { formatIndonesianDate, formatIndonesianTime } from "@/lib/utils";
import { matchStatusLabel } from "@/lib/matches/constants";
import { matchStartInstant } from "@/lib/matches/challenge-core.mjs";
import { ERROR_LOAD, logError } from "@/lib/errors";
import { CollapsibleSection } from "@/components/matches/collapsible-section";

export const dynamic = "force-dynamic";

interface MatchSection {
  key: string;
  title: string;
  description: string;
  matches: OpenMatchDetail[];
}

function badgeVariant(status: string): "default" | "secondary" | "success" | "destructive" | "outline" {
  if (status === "confirmed" || status === "completed") return "success";
  if (status === "pending" || status === "open") return "default";
  if (status === "disputed" || status === "rejected") return "destructive";
  return "secondary";
}

function isInvitee(match: OpenMatchDetail, userId: string): boolean {
  return match.invitedPlayers.some((player) => player.userId === userId);
}

function isSlotRequestPending(match: OpenMatchDetail): boolean {
  return match.viewerParticipationStatus === "pending";
}

function isSlotRequestRejected(match: OpenMatchDetail): boolean {
  return match.viewerParticipationStatus === "rejected";
}

function isUpcoming(match: OpenMatchDetail, now: Date): boolean {
  const start = matchStartInstant(match.matchDate, match.startTime);
  return start ? start.getTime() > now.getTime() : false;
}

export default async function MyMatchesPage() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?redirectTo=/matches/mine");
  }

  let matches: OpenMatchDetail[] = [];
  let loadError: string | null = null;
  try {
    matches = await getMyMatches(user.id, 50, { includeInvited: true, includePast: true });
  } catch (error) {
    logError("matches.mine", error, { userId: user.id });
    loadError = ERROR_LOAD;
  }

  const now = new Date();
  const sections: MatchSection[] = [
    {
      key: "request_pending",
      title: "Permohonan Slot Menunggu",
      description: "Permohonan slot Anda sedang menunggu persetujuan host.",
      matches: matches.filter(isSlotRequestPending),
    },
    {
      key: "request_rejected",
      title: "Permohonan Slot Ditolak",
      description: "Host belum menerima permohonan slot Anda.",
      matches: matches.filter(isSlotRequestRejected),
    },
    {
      key: "invited",
      title: "Tantangan Menunggu Jawaban",
      description: "Tantangan yang perlu Anda terima atau tolak sebelum jadwalnya lewat.",
      matches: matches.filter((match) => isInvitee(match, user.id)),
    },
    {
      key: "confirmation",
      title: "Menunggu Konfirmasi Hasil",
      description: "Hasil sudah dikirim. Konfirmasi atau sanggah dalam 24 jam.",
      matches: matches.filter(
        (match) =>
          !isInvitee(match, user.id) &&
          !isSlotRequestPending(match) &&
          !isSlotRequestRejected(match) &&
          match.status === "pending"
      ),
    },
    {
      key: "upcoming",
      title: "Akan Datang",
      description: "Pertandingan yang belum dimulai.",
      matches: matches.filter(
        (match) =>
          !isInvitee(match, user.id) &&
          !isSlotRequestPending(match) &&
          !isSlotRequestRejected(match) &&
          match.status !== "pending" &&
          ["open", "full", "in_progress"].includes(match.status) &&
          isUpcoming(match, now)
      ),
    },
    {
      key: "awaiting_result",
      title: "Menunggu Hasil",
      description: "Jadwal sudah lewat. Kirim hasil beserta foto bukti pertandingan.",
      matches: matches.filter(
        (match) =>
          !isInvitee(match, user.id) &&
          !isSlotRequestPending(match) &&
          !isSlotRequestRejected(match) &&
          match.status !== "pending" &&
          ["open", "full", "in_progress"].includes(match.status) &&
          !isUpcoming(match, now)
      ),
    },
    {
      key: "completed",
      title: "Selesai",
      description: "Pertandingan yang hasilnya sudah dikonfirmasi.",
      matches: matches.filter(
        (match) =>
          !isInvitee(match, user.id) &&
          !isSlotRequestPending(match) &&
          !isSlotRequestRejected(match) &&
          ["confirmed", "completed"].includes(match.status)
      ),
    },
    {
      key: "inactive",
      title: "Tidak Aktif",
      description: "Pertandingan yang dibatalkan, kedaluwarsa, atau ditolak.",
      matches: matches.filter(
        (match) =>
          !isInvitee(match, user.id) &&
          !isSlotRequestPending(match) &&
          !isSlotRequestRejected(match) &&
          ["cancelled", "expired", "declined", "rejected", "disputed"].includes(match.status)
      ),
    },
  ].filter((section) => section.matches.length > 0);

  return (
    <div className="flex-1 bg-slate-50 py-4 md:py-12">
      <div className="page-shell space-y-4 md:space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1.5">
            <Link
              href="/matches"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Kembali ke Pertandingan
            </Link>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
              Pertandingan Saya
            </h1>
            <p className="max-w-xl text-xs leading-relaxed text-slate-500 sm:text-sm">
              Semua pertandingan dan tantangan yang melibatkan Anda, lengkap dengan statusnya.
            </p>
          </div>
          <Link href="/matches/new">
            <Button variant="tennis" className="gap-2 text-matchpoin-navy font-bold">
              <Plus className="h-4 w-4" />
              Buat Pertandingan
            </Button>
          </Link>
        </div>

        {loadError && (
          <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
            {loadError}
          </div>
        )}

        {!loadError && sections.length === 0 && (
          <EmptyState
            icon={Calendar}
            title="Belum Ada Pertandingan"
            description="Buat open match atau tantang pemain lain untuk mulai bertanding."
            action={
              <Link href="/matches/new">
                <Button variant="tennis" size="sm" className="text-matchpoin-navy font-bold">
                  Buat Pertandingan
                </Button>
              </Link>
            }
          />
        )}

        {sections.map((section) => (
          <CollapsibleSection key={section.key} defaultOpen={section.key === "upcoming"}>
            <summary className="flex cursor-pointer list-none items-start justify-between gap-3 marker:hidden [&::-webkit-details-marker]:hidden">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 font-heading text-lg font-extrabold text-slate-900">
                  {section.key === "completed" ? (
                    <Trophy className="h-4 w-4 text-matchpoin-tennis" />
                  ) : (
                    <Calendar className="h-4 w-4 text-matchpoin-tennis" />
                  )}
                  {section.title}
                  <Badge variant="secondary" className="text-[10px]">
                    {section.matches.length}
                  </Badge>
                </h2>
                <p className="text-[11px] text-slate-500">{section.description}</p>
              </div>
              <span
                aria-hidden
                className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-500 transition-transform group-open:rotate-180"
              >
                <ChevronDown className="h-4 w-4" />
              </span>
            </summary>

            <div className="grid gap-3 md:grid-cols-2">
              {section.matches.map((match) => (
                <Link
                  key={`${section.key}-${match.id}`}
                  href={`/matches/${match.id}`}
                  className="flex w-full min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="truncate font-heading text-sm font-bold text-slate-900">
                        {match.title}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-slate-500">{match.categoryLabel}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <Badge variant={badgeVariant(match.status)} className="text-[10px]">
                        {matchStatusLabel(match.status)}
                      </Badge>
                      {match.isChallenge && (
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-amber-700">
                          Tantangan
                        </span>
                      )}
                      {match.organizerId === user.id && (
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-matchpoin-navy">
                          Anda buat
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5 text-[11px] text-slate-600">
                    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                      <Calendar className="h-3.5 w-3.5 text-slate-400" />
                      {formatIndonesianDate(match.matchDate, {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                      <Clock className="ml-1 h-3.5 w-3.5 text-slate-400" />
                      {formatIndonesianTime(`1970-01-01T${match.startTime}+08:00`)}
                    </p>
                    <p className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      <span className="truncate">{match.courtName}</span>
                    </p>
                  </div>

                  {isInvitee(match, user.id) && (
                    <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-800">
                      Buka detail untuk menerima atau menolak tantangan.
                    </p>
                  )}

                  {isSlotRequestPending(match) && (
                    <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold text-amber-800">
                      Menunggu persetujuan host.
                    </p>
                  )}

                  {isSlotRequestRejected(match) && (
                    <p className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10px] font-semibold text-rose-700">
                      Permohonan slot ditolak host.
                    </p>
                  )}

                  <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 pt-3 text-[11px]">
                    <span className="flex shrink-0 items-center gap-1.5 text-slate-500">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      <strong className="text-slate-800">{match.currentPlayers}</strong>/
                      {match.maxPlayers} pemain
                    </span>
                    <span className="flex min-w-0 items-center justify-end gap-1.5 text-right text-slate-600">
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
                      <span className="truncate">
                        <span className="text-slate-400">Host:</span>{" "}
                        <strong className="text-slate-800">
                          <PlayerName
                            name={match.organizerName}
                            rating={match.organizerRating}
                          />
                        </strong>
                      </span>
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </CollapsibleSection>
        ))}
      </div>
    </div>
  );
}
