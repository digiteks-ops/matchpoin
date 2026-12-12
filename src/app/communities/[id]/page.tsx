import { notFound } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CommunityLogo } from "@/components/community/community-logo";
import { CommunityMembershipActions } from "@/components/community/community-membership-actions";
import { CommunityHostList } from "@/components/community/community-host-list";
import { CommunityJoinRequests } from "@/components/community/community-join-requests";
import { CommunityLogoUploader } from "@/components/community/community-logo-uploader";
import { CommunityMemberManager } from "@/components/community/community-member-manager";
import { CommunitySettingsForm } from "@/components/community/community-settings-form";
import { HostRequestInbox } from "@/components/community/host-request-inbox";
import { Pagination } from "@/components/ui/pagination";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import { formatRatingValue } from "@/lib/players/player-name-core.mjs";
import {
  getCommunity,
  getCommunityLeague,
  getCommunityMembershipDetail,
  listCommunityMembers,
  listHostCommunities,
  listPendingInvites,
  listPendingJoinRequests,
  whatsappChatUrl,
  type CommunityJoinRequest,
  type CommunityMembershipStatus,
  type CommunityMember,
  type CommunityWithMeta,
} from "@/lib/supabase/community-service";
import {
  listCommunityHosts,
  listPendingHostJoinRequests,
  type CommunityHostEntry,
  type HostRequestRow,
} from "@/lib/supabase/community-host-service";
import { getPublicPlayers } from "@/lib/supabase/public-player-service";
import type { CommunityLeague } from "@/lib/community/community-league-core.mjs";
import {
  clampPage,
  pageOffset,
  parsePageParam,
  totalPagesFor,
} from "@/lib/players/pagination";
import { MapPin, MessageCircle, Settings, Trophy, Users } from "lucide-react";

export const dynamic = "force-dynamic";

/** Liga Komunitas menampilkan maksimal 15 pemain per halaman. */
const LEAGUE_PAGE_SIZE = 15;

export default async function CommunityPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { page?: string };
}) {
  let community: CommunityWithMeta | null = null;
  try {
    community = await getCommunity(params.id);
  } catch (error) {
    logError("community.page", error, { communityId: params.id });
  }

  if (!community) notFound();

  let members: CommunityMember[] = [];
  try {
    members = await listCommunityMembers(community.id);
  } catch (error) {
    logError("community.page.members", error, { communityId: community.id });
  }

  let league: CommunityLeague = { totalMatches: 0, rows: [] };
  try {
    league = await getCommunityLeague(community.id, members);
  } catch (error) {
    logError("community.page.league", error, { communityId: community.id });
  }

  const chatUrl = whatsappChatUrl(community.admin_phone);

  const leagueTotalPages = totalPagesFor(league.rows.length, LEAGUE_PAGE_SIZE);
  const leaguePage = clampPage(parsePageParam(searchParams?.page), leagueTotalPages);
  const leagueStart = pageOffset(leaguePage, LEAGUE_PAGE_SIZE);
  const leagueRows = league.rows.slice(leagueStart, leagueStart + LEAGUE_PAGE_SIZE);

  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let membership: CommunityMembershipStatus | "host" = "none";
  let invited = false;
  if (user) {
    if (community.admin_id === user.id) {
      membership = "host";
    } else {
      try {
        const detail = await getCommunityMembershipDetail(user.id, community.id);
        membership = detail.status;
        invited = detail.invited;
      } catch (error) {
        logError("community.page.membership", error, {
          communityId: community.id,
          userId: user.id,
        });
      }
    }
  }

  // Pengaturan komunitas hanya dimuat dan dirender untuk host komunitas ini.
  // Pemain biasa cukup melihat profil komunitas dan klasemen.
  const isMainHost = Boolean(user && community.admin_id === user.id);
  let isHostViewer = isMainHost;
  let pendingRequests: CommunityJoinRequest[] = [];
  let pendingInvites: CommunityJoinRequest[] = [];
  let hosts: CommunityHostEntry[] = [];
  let hostRequests: HostRequestRow[] = [];
  let candidates: {
    userId: string;
    displayName: string;
    cityName: string;
    currentRating: number | null;
  }[] = [];

  if (user && !isHostViewer) {
    try {
      const hosted = await listHostCommunities(user.id);
      isHostViewer = hosted.some((entry) => entry.id === community.id);
    } catch (error) {
      logError("community.page.host_status", error, {
        communityId: community.id,
        userId: user.id,
      });
    }
  }

  if (isHostViewer) {
    membership = "host";
  }

  if (user && isHostViewer) {
    const [pendingResult, inviteResult, hostResult, hostRequestResult, playerResult] =
      await Promise.all([
        listPendingJoinRequests(user.id, community.id).catch((error) => {
          logError("community.page.join_requests", error, { communityId: community.id });
          return [] as CommunityJoinRequest[];
        }),
        listPendingInvites(user.id, community.id).catch((error) => {
          logError("community.page.invites", error, { communityId: community.id });
          return [] as CommunityJoinRequest[];
        }),
        listCommunityHosts(community.id).catch((error) => {
          logError("community.page.hosts", error, { communityId: community.id });
          return [] as CommunityHostEntry[];
        }),
        isMainHost
          ? listPendingHostJoinRequests(user.id).catch((error) => {
              logError("community.page.host_requests", error, { userId: user.id });
              return [] as HostRequestRow[];
            })
          : Promise.resolve([] as HostRequestRow[]),
        getPublicPlayers(200, "name").catch((error) => {
          logError("community.page.players", error, { communityId: community.id });
          return [];
        }),
      ]);
    pendingRequests = pendingResult;
    pendingInvites = inviteResult;
    hosts = hostResult;
    hostRequests = hostRequestResult;
    candidates = playerResult.map((player) => ({
      userId: player.userId,
      displayName: player.displayName,
      cityName: player.cityName,
      currentRating: player.currentRating,
    }));
  }

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="page-shell space-y-5">
        <Card className="overflow-hidden border-slate-200">
          <div className="h-2 bg-matchpoin-tennis" />
          <CardHeader className="gap-4">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <CommunityLogo
                  src={community.logo_url}
                  name={community.name}
                  size="lg"
                  className="shrink-0"
                />
                <div className="min-w-0 space-y-1.5">
                  <Badge variant="tennis">Komunitas</Badge>
                  <CardTitle className="text-2xl">{community.name}</CardTitle>
                  <CardDescription className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" />
                      {community.city || "Kota belum diisi"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" />
                      {community.member_count} anggota
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Trophy className="h-3.5 w-3.5" />
                      {league.totalMatches} pertandingan
                    </span>
                    <span>Admin: {community.admin_name || "Belum diisi"}</span>
                  </CardDescription>
                </div>
              </div>
              <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
                {chatUrl ? (
                  <a href={chatUrl} target="_blank" rel="noopener noreferrer">
                    <Button
                      variant="tennis"
                      className="gap-1.5 text-xs font-bold text-matchpoin-navy"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Chat Admin
                    </Button>
                  </a>
                ) : (
                  <span title="Nomor admin belum tersedia" className="inline-flex">
                    <Button
                      variant="tennis"
                      disabled
                      title="Nomor admin belum tersedia"
                      className="gap-1.5 text-xs font-bold text-matchpoin-navy"
                    >
                      <MessageCircle className="h-4 w-4" />
                      Chat Admin
                    </Button>
                  </span>
                )}
              </div>
            </div>

            {community.description && (
              <p className="whitespace-pre-line rounded-xl border border-slate-100 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                {community.description}
              </p>
            )}

            <CommunityMembershipActions
              communityId={community.id}
              communityName={community.name}
              membership={membership}
              isLoggedIn={Boolean(user)}
              invited={invited}
            />
          </CardHeader>
        </Card>

        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Trophy className="h-4 w-4 text-matchpoin-navy" />
              Liga Komunitas
            </CardTitle>
            <CardDescription className="text-xs">
              Peringkat pemain komunitas ini berdasarkan MPR. Hanya hasil
              pertandingan yang sudah dikonfirmasi yang dihitung. Klasemen ini
              bersifat informasi komunitas; kualifikasi{" "}
              <Link
                href="/tournament"
                className="font-semibold text-matchpoin-navy underline"
              >
                Main Event
              </Link>{" "}
              diambil dari klasemen global per kategori.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {league.rows.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                Belum ada anggota untuk ditampilkan.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full table-fixed text-xs">
                  {/* Lebar kolom dipatok agar tabel tidak pernah melebar
                      melewati kartu di layar kecil (360px), sehingga tidak
                      perlu scroll ke samping. Kolom "Main" disembunyikan di
                      mobile dan digabung ke sub-baris nama pemain. */}
                  <colgroup>
                    <col className="w-[10%]" />
                    <col className="w-[46%] sm:w-[40%]" />
                    <col className="w-[20%] sm:w-[18%]" />
                    <col className="hidden w-[14%] sm:table-column" />
                    <col className="w-[24%] sm:w-[18%]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-slate-500">
                      <th scope="col" className="py-2 pr-1 font-semibold">#</th>
                      <th scope="col" className="py-2 pr-2 font-semibold">Pemain</th>
                      <th scope="col" className="py-2 pr-1 text-right font-semibold">MPR</th>
                      <th scope="col" className="hidden py-2 pr-2 text-right font-semibold sm:table-cell">Main</th>
                      <th scope="col" className="py-2 text-right font-semibold">M–K</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leagueRows.map((row) => (
                      <tr
                        key={row.userId}
                        className="border-b border-slate-50 last:border-0"
                      >
                        <td className="py-2 pr-1 font-semibold text-slate-500">
                          {row.rank}
                        </td>
                        <td className="py-2 pr-2 font-medium text-slate-800">
                          <span className="block truncate" title={row.name}>
                            {row.name}
                          </span>
                          <span className="mt-0.5 block truncate text-[10px] font-normal text-slate-400 sm:hidden">
                            {row.played} main
                          </span>
                        </td>
                        <td className="py-2 pr-1 text-right font-semibold text-matchpoin-navy">
                          {formatRatingValue(row.rating) ?? "-"}
                        </td>
                        <td className="hidden py-2 pr-2 text-right text-slate-600 sm:table-cell">
                          {row.played}
                        </td>
                        <td className="py-2 text-right text-slate-600">
                          {row.wins}–{row.losses}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {league.rows.length > 0 && (
              <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
                <p className="text-center text-[11px] text-slate-500">
                  Menampilkan {leagueStart + 1}–{leagueStart + leagueRows.length} dari{" "}
                  {league.rows.length} pemain
                </p>
                <Pagination
                  page={leaguePage}
                  totalPages={leagueTotalPages}
                  hrefForPage={(page) =>
                    page <= 1
                      ? `/communities/${community.id}`
                      : `/communities/${community.id}?page=${page}`
                  }
                />
              </div>
            )}
          </CardContent>
        </Card>

        {isHostViewer && (
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Settings className="h-4 w-4 text-matchpoin-navy" />
                Kelola Komunitas
              </CardTitle>
              <CardDescription className="text-xs">
                Pengaturan ini hanya muncul untuk host komunitas.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div>
                <h3 className="mb-3 font-heading text-sm font-bold text-slate-900">
                  Logo Komunitas
                </h3>
                <CommunityLogoUploader
                  communityId={community.id}
                  communityName={community.name}
                  logoUrl={community.logo_url}
                />
              </div>

              <div className="border-t border-slate-100 pt-5">
                <h3 className="mb-3 font-heading text-sm font-bold text-slate-900">
                  Pengaturan Komunitas
                </h3>
                <CommunitySettingsForm
                  community={{
                    id: community.id,
                    name: community.name,
                    description: community.description,
                    city: community.city,
                    admin_phone: community.admin_phone,
                  }}
                />
              </div>

              <div className="border-t border-slate-100 pt-5">
                <h3 className="mb-1 font-heading text-sm font-bold text-slate-900">
                  Host Komunitas
                </h3>
                <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                  Satu komunitas dapat dikelola beberapa host. Hanya host utama yang dapat
                  menerima host baru.
                </p>
                <CommunityHostList hosts={hosts} />
              </div>

              {isMainHost && (
                <div className="border-t border-slate-100 pt-5">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-heading text-sm font-bold text-slate-900">
                        Pengajuan Menjadi Host
                      </h3>
                      <p className="text-[11px] leading-relaxed text-slate-500">
                        Pemain yang ingin ikut mengelola komunitas Anda.
                      </p>
                    </div>
                    <Badge
                      variant={hostRequests.length > 0 ? "destructive" : "secondary"}
                      className="shrink-0 text-[10px]"
                    >
                      {hostRequests.length} menunggu
                    </Badge>
                  </div>
                  <HostRequestInbox requests={hostRequests} />
                </div>
              )}

              <div className="border-t border-slate-100 pt-5">
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-heading text-sm font-bold text-slate-900">
                      Permintaan Bergabung
                    </h3>
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      Setujui permintaan pemain yang ingin bergabung ke komunitas ini.
                    </p>
                  </div>
                  <Badge
                    variant={pendingRequests.length > 0 ? "destructive" : "secondary"}
                    className="shrink-0 text-[10px]"
                  >
                    {pendingRequests.length} menunggu
                  </Badge>
                </div>
                <CommunityJoinRequests
                  communityId={community.id}
                  requests={pendingRequests}
                />
              </div>

              <div className="border-t border-slate-100 pt-5">
                <h3 className="mb-1 font-heading text-sm font-bold text-slate-900">
                  Anggota & Undangan
                </h3>
                <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                  Kirim undangan dan kelola anggota komunitas.
                </p>
                <CommunityMemberManager
                  communityId={community.id}
                  members={members}
                  pendingInvites={pendingInvites}
                  candidates={candidates}
                />
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
