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
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import {
  getCommunity,
  getCommunityLeague,
  getCommunityMembershipDetail,
  listCommunityMembers,
  whatsappChatUrl,
  type CommunityMembershipStatus,
  type CommunityMember,
  type CommunityWithMeta,
} from "@/lib/supabase/community-service";
import type { CommunityLeague } from "@/lib/community/community-league-core.mjs";
import { formatIndonesianDate } from "@/lib/utils";
import { MapPin, MessageCircle, Trophy, Users } from "lucide-react";

export const dynamic = "force-dynamic";

function initialOf(value: string): string {
  return value.trim().charAt(0).toUpperCase() || "P";
}

export default async function CommunityPage({
  params,
}: {
  params: { id: string };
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
              pertandingan yang sudah dikonfirmasi yang dihitung. Peringkat
              teratas Liga Komunitas menjadi jalur kualifikasi ke{" "}
              <Link
                href="/tournament"
                className="font-semibold text-matchpoin-navy underline"
              >
                Main Event
              </Link>
              .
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
                    {league.rows.map((row) => (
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
                          {row.rating ?? "-"}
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
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="text-base">Anggota Komunitas</CardTitle>
            <CardDescription className="text-xs">
              {community.member_count} pemain disetujui. Admin komunitas tampil
              terpisah dan tidak dihitung sebagai anggota.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 sm:grid-cols-2">
              <li className="flex items-center gap-3 rounded-xl border border-matchpoin-navy/20 bg-matchpoin-navy/5 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-matchpoin-navy text-xs font-bold text-matchpoin-tennis">
                  {initialOf(community.admin_name || "Admin")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-slate-800">
                    {community.admin_name || "Admin komunitas"}
                  </span>
                  <span className="block text-[10px] text-slate-500">
                    Admin komunitas
                  </span>
                </span>
              </li>
              {members.map((member) => {
                const name = member.display_name || member.full_name || "Pemain";
                return (
                  <li
                    key={member.id}
                    className="flex items-center gap-3 rounded-xl border border-slate-100 p-3"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-matchpoin-navy text-xs font-bold text-matchpoin-tennis">
                      {initialOf(name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-800">
                        {name}
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        {member.role === "host" ? "Host" : "Pemain"} · Bergabung{" "}
                        {formatIndonesianDate(member.joined_at, {
                          day: "numeric",
                          month: "short",
                          year: "numeric",
                        })}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
            {members.length === 0 && (
              <p className="mt-2 rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
                Belum ada pemain yang bergabung.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
