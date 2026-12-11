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
import { HostMatchList } from "@/components/matches/host-match-list";
import { ReferralLinkCard } from "@/components/community/referral-link-card";
import { requirePageHost } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listHostCommunities,
  type CommunityWithMeta,
} from "@/lib/supabase/community-service";
import {
  getCommunityReferralSummary,
  type CommunityReferralSummary,
} from "@/lib/supabase/referral-service";
import {
  listHostCreatedMatches,
  type HostMatchRow,
} from "@/lib/services/host-match-list-service";
import {
  ClipboardList,
  ExternalLink,
  MapPin,
  MessageCircle,
  ShieldPlus,
  Users,
} from "lucide-react";

export const dynamic = "force-dynamic";

export default async function HostDashboardPage({
  searchParams,
}: {
  searchParams?: { community?: string };
}) {
  const session = await requirePageHost("/host");
  const hostId = session.user.id;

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

  let referral: CommunityReferralSummary = { code: null, count: 0, registrations: [] };
  if (community) {
    try {
      referral = await getCommunityReferralSummary(community.id);
    } catch (error) {
      logError("host.dashboard.referral", error, { communityId: community.id });
    }
  }

  let hostMatches: HostMatchRow[] = [];
  try {
    hostMatches = await listHostCreatedMatches(hostId);
  } catch (error) {
    logError("host.dashboard.matches", error, { hostId });
  }

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="page-shell space-y-5">
        <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
              Area Host
            </p>
            <h1 className="font-heading text-xl font-extrabold text-slate-900 sm:text-2xl">
              Dasbor Host
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
              Kelola pertandingan dan pantau komunitas Anda.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/matches/new">
              <Button variant="tennis" size="sm" className="gap-1.5 text-xs font-bold text-matchpoin-navy">
                <ClipboardList className="h-4 w-4" />
                Buat Pertandingan
              </Button>
            </Link>
            <Link href="/host/matches/record">
              <Button variant="outline" size="sm" className="gap-1.5 text-xs">
                <ClipboardList className="h-4 w-4" />
                Catat Hasil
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

        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
          {loadError ? (
            <Card className="border-rose-200">
              <CardContent className="p-6 text-sm text-rose-600">
                Data komunitas belum bisa dimuat. Coba muat ulang halaman.
              </CardContent>
            </Card>
          ) : !community ? (
            <Card className="border-slate-200">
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
                    Buat Komunitas
                  </Button>
                </Link>
                <p className="text-[11px] leading-relaxed text-slate-500">
                  Anda juga dapat bergabung sebagai host tambahan pada komunitas yang sudah ada
                  melalui halaman yang sama.
                </p>
              </CardContent>
            </Card>
          ) : (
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
                  communityName={community.name}
                  registrations={referral.registrations}
                />
              </CardContent>
            </Card>
          )}

          <div className="space-y-5">
            <Card className="border-slate-200">
              <CardHeader className="space-y-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base font-bold text-slate-900">
                      Pertandingan yang Anda Buat
                    </CardTitle>
                    <CardDescription className="text-xs leading-relaxed">
                      Semua pertandingan yang Anda buat sebagai host, termasuk yang Anda
                      buat tanpa ikut bermain.
                    </CardDescription>
                  </div>
                  <Link href="/matches/mine">
                    <Button variant="outline" size="sm" className="shrink-0 text-xs">
                      Pertandingan Saya
                    </Button>
                  </Link>
                </div>
              </CardHeader>
              <CardContent>
                <HostMatchList matches={hostMatches} />
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}