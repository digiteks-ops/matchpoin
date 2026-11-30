import Link from "next/link";
import { headers } from "next/headers";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { CommunityHostList } from "@/components/community/community-host-list";
import { CommunityJoinRequests } from "@/components/community/community-join-requests";
import { CommunityLogo } from "@/components/community/community-logo";
import { CommunityLogoUploader } from "@/components/community/community-logo-uploader";
import { CommunityMemberManager } from "@/components/community/community-member-manager";
import { CommunitySettingsForm } from "@/components/community/community-settings-form";
import { HostRequestInbox } from "@/components/community/host-request-inbox";
import { ReferralLinkCard } from "@/components/community/referral-link-card";
import { requirePageHost } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listCommunityMembers,
  listHostCommunities,
  listPendingInvites,
  listPendingJoinRequests,
  type CommunityJoinRequest,
  type CommunityMember,
  type CommunityWithMeta,
} from "@/lib/supabase/community-service";
import {
  listCommunityHosts,
  listPendingHostJoinRequests,
  type CommunityHostEntry,
  type HostRequestRow,
} from "@/lib/supabase/community-host-service";
import { getCommunityReferralSummary } from "@/lib/supabase/referral-service";
import { getPublicPlayers } from "@/lib/supabase/public-player-service";
import { ClipboardList, ExternalLink, MapPin, MessageCircle, ShieldPlus, Users } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HostDashboardPage({
  searchParams,
}: {
  searchParams?: { community?: string };
}) {
  const session = await requirePageHost("/host");
  const hostId = session.user.id;

  // Origin dipakai untuk menampilkan tautan referral yang lengkap (bukan path
  // relatif) supaya host bisa langsung menyalinnya ke WhatsApp.
  const headerList = headers();
  const hostHeader = headerList.get("x-forwarded-host") || headerList.get("host") || "";
  const proto =
    headerList.get("x-forwarded-proto") ||
    (hostHeader.startsWith("localhost") || hostHeader.startsWith("127.0.0.1")
      ? "http"
      : "https");
  const requestOrigin = hostHeader ? `${proto}://${hostHeader}` : "";

  let communities: CommunityWithMeta[] = [];
  let loadError = false;
  try {
    communities = await listHostCommunities(hostId);
  } catch (error) {
    logError("host.dashboard.community", error, { userId: hostId });
    loadError = true;
  }

  // Host dapat mengelola lebih dari satu komunitas; pilihan disimpan di URL
  // agar tautan ke dasbor komunitas tertentu dapat dibagikan.
  const selectedId = searchParams?.community ?? "";
  const community =
    communities.find((entry) => entry.id === selectedId) ?? communities[0] ?? null;
  const isMainHost = Boolean(community && community.admin_id === hostId);

  let referral = { code: null as string | null, count: 0 };
  let members: CommunityMember[] = [];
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

  if (community) {
    const [
      memberResult,
      pendingResult,
      inviteResult,
      playerResult,
      referralResult,
      hostResult,
      hostRequestResult,
    ] = await Promise.all([
      listCommunityMembers(community.id).catch((error) => {
        logError("host.dashboard.members", error, { communityId: community?.id });
        return [] as CommunityMember[];
      }),
      listPendingJoinRequests(hostId, community.id).catch((error) => {
        logError("host.dashboard.join_requests", error, { communityId: community?.id });
        return [] as CommunityJoinRequest[];
      }),
      listPendingInvites(hostId, community.id).catch((error) => {
        logError("host.dashboard.invites", error, { communityId: community?.id });
        return [] as CommunityJoinRequest[];
      }),
      getPublicPlayers(200, "name").catch((error) => {
        logError("host.dashboard.players", error, { userId: hostId });
        return [];
      }),
      getCommunityReferralSummary(community.id).catch((error) => {
        logError("host.dashboard.referral", error, { communityId: community?.id });
        return { code: null, count: 0 };
      }),
      listCommunityHosts(community.id).catch((error) => {
        logError("host.dashboard.hosts", error, { communityId: community?.id });
        return [] as CommunityHostEntry[];
      }),
      isMainHost
        ? listPendingHostJoinRequests(hostId).catch((error) => {
            logError("host.dashboard.host_requests", error, { userId: hostId });
            return [] as HostRequestRow[];
          })
        : Promise.resolve([] as HostRequestRow[]),
    ]);
    members = memberResult;
    pendingRequests = pendingResult;
    pendingInvites = inviteResult;
    referral = referralResult;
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
      <div className="container mx-auto max-w-6xl space-y-5 px-4 sm:px-6">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
              Area Host
            </p>
            <h1 className="font-heading text-xl font-extrabold text-slate-900 sm:text-2xl">
              Dasbor Host
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
              Kelola komunitas, anggota, dan kontak admin.
            </p>
            {pendingRequests.length > 0 && (
              <Badge variant="destructive" className="mt-2">
                {pendingRequests.length} permintaan bergabung menunggu
              </Badge>
            )}
            {hostRequests.length > 0 && (
              <Badge variant="destructive" className="mt-2 ml-2">
                {hostRequests.length} pengajuan host menunggu
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/host/matches/new">
              <Button variant="tennis" size="sm" className="gap-1.5 text-xs font-bold text-matchpoin-navy">
                <ClipboardList className="h-4 w-4" />
                Buat Pertandingan
              </Button>
            </Link>
            {community && (
              <Link href={`/communities/${community.id}`}>
                <Button variant="outline" size="sm" className="gap-1.5 text-xs">
                  <ExternalLink className="h-4 w-4" />
                  Halaman Komunitas
                </Button>
              </Link>
            )}
            <Link href="/player">
              <Button variant="ghost" size="sm" className="gap-1.5 text-xs">
                Dasbor Pemain
              </Button>
            </Link>
          </div>
        </div>

        {communities.length > 1 && (
          <div className="flex flex-wrap gap-2">
            {communities.map((entry) => {
              const active = community?.id === entry.id;
              return (
                <Link
                  key={entry.id}
                  href={`/host?community=${entry.id}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active
                      ? "border-matchpoin-navy bg-matchpoin-navy text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-matchpoin-navy/40"
                  }`}
                >
                  <CommunityLogo src={entry.logo_url} name={entry.name} size="xs" />
                  {entry.name}
                  {entry.admin_id === hostId && (
                    <span
                      className={`text-[9px] uppercase tracking-wide ${
                        active ? "text-matchpoin-tennis" : "text-slate-400"
                      }`}
                    >
                      utama
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        )}

        {loadError ? (
          <Card className="border-rose-200">
            <CardContent className="p-6 text-sm text-rose-600">
              Data komunitas belum bisa dimuat. Coba muat ulang halaman.
            </CardContent>
          </Card>
        ) : !community ? (
          <Card className="mx-auto max-w-2xl border-slate-200">
            <CardHeader>
              <CardTitle>Belum Ada Komunitas</CardTitle>
              <CardDescription>
                Komunitas baru kini didaftarkan lewat pengajuan dan disetujui Super Admin.
                Setelah disetujui, Anda otomatis menjadi host utama komunitas tersebut.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Link href="/jadi-host">
                <Button variant="tennis" className="gap-1.5 text-xs font-bold text-matchpoin-navy">
                  <ShieldPlus className="h-4 w-4" />
                  Daftarkan Komunitas
                </Button>
              </Link>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Anda juga dapat bergabung sebagai host tambahan pada komunitas yang sudah ada
                melalui halaman yang sama.
              </p>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="border-slate-200">
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <CommunityLogo
                      src={community.logo_url}
                      name={community.name}
                      size="md"
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <CardTitle className="truncate">{community.name}</CardTitle>
                      <CardDescription className="mt-1 flex items-center gap-1 text-xs">
                        <MapPin className="h-3.5 w-3.5" />
                        {community.city || "Kota belum diisi"}
                      </CardDescription>
                    </div>
                  </div>
                  <Badge variant="tennis">
                    {isMainHost ? "Host Utama" : "Host"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-slate-500">Host Utama</span>
                    <span className="truncate font-semibold text-slate-800">
                      {isMainHost ? "Anda" : community.admin_name || "Belum ditentukan"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-slate-500">
                      <Users className="h-3.5 w-3.5" />
                      Anggota
                    </span>
                    <span className="font-semibold text-slate-800">
                      {community.member_count}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-slate-500">
                      <MessageCircle className="h-3.5 w-3.5" />
                      WhatsApp
                    </span>
                    <span className="truncate font-semibold text-slate-800">
                      {community.admin_phone || "Belum tersedia"}
                    </span>
                  </div>
                </div>

                <ReferralLinkCard
                  code={referral.code}
                  count={referral.count}
                  origin={requestOrigin}
                  communityName={community.name}
                />

                <div className="border-t border-slate-100 pt-4">
                  <h3 className="mb-3 font-heading text-sm font-bold text-slate-900">
                    Logo Komunitas
                  </h3>
                  <CommunityLogoUploader
                    communityId={community.id}
                    communityName={community.name}
                    logoUrl={community.logo_url}
                  />
                </div>

                <div className="border-t border-slate-100 pt-4">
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

                <div className="border-t border-slate-100 pt-4">
                  <h3 className="mb-1 font-heading text-sm font-bold text-slate-900">
                    Host Komunitas
                  </h3>
                  <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
                    Satu komunitas dapat dikelola beberapa host. Hanya host utama yang dapat
                    menerima host baru.
                  </p>
                  <CommunityHostList hosts={hosts} />
                </div>
              </CardContent>
            </Card>

            <div className="space-y-5">
              {isMainHost && (
                <Card className="border-slate-200">
                  <CardHeader>
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <CardTitle className="text-base">Pengajuan Menjadi Host</CardTitle>
                        <CardDescription className="text-xs">
                          Pemain yang ingin ikut mengelola komunitas Anda.
                        </CardDescription>
                      </div>
                      <Badge
                        variant={hostRequests.length > 0 ? "destructive" : "secondary"}
                        className="shrink-0 text-[10px]"
                      >
                        {hostRequests.length} menunggu
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <HostRequestInbox requests={hostRequests} />
                  </CardContent>
                </Card>
              )}

              <Card className="border-slate-200">
                <CardHeader>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <CardTitle className="text-base">Anggota & Pendaftaran</CardTitle>
                      <CardDescription className="text-xs">
                        Setujui permintaan bergabung, kirim undangan, lalu kelola anggota komunitas.
                      </CardDescription>
                    </div>
                    <Badge
                      variant={pendingRequests.length > 0 ? "destructive" : "secondary"}
                      className="shrink-0 text-[10px]"
                    >
                      {pendingRequests.length} menunggu
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="space-y-2 border-b border-slate-100 pb-4">
                    <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-500">
                      Permintaan Bergabung
                    </h4>
                    <CommunityJoinRequests
                      communityId={community.id}
                      requests={pendingRequests}
                    />
                  </div>
                  <CommunityMemberManager
                    communityId={community.id}
                    members={members}
                    pendingInvites={pendingInvites}
                    candidates={candidates}
                  />
                </CardContent>
              </Card>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
