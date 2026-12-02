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
import { logError } from "@/lib/errors";
import {
  listPublicCommunities,
  type PublicCommunity,
} from "@/lib/supabase/community-service";
import { MapPin, Search, Users } from "lucide-react";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Komunitas Tennis Makassar — MATCHPOIN",
  description: "Temukan komunitas tenis, lihat anggota, dan ajukan bergabung.",
};

export default async function CommunitiesPage() {
  let communities: PublicCommunity[] = [];
  try {
    communities = await listPublicCommunities();
  } catch (error) {
    logError("communities.list.page", error);
  }

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-6">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-bold uppercase tracking-wider text-matchpoin-navy">
            <Users className="h-3.5 w-3.5 text-matchpoin-tennis" />
            Komunitas
          </div>
          <h1 className="font-heading text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Komunitas Tennis
          </h1>
          <p className="max-w-xl text-xs leading-relaxed text-slate-500 sm:text-sm">
            Pilih komunitas, lihat anggotanya, lalu ajukan permintaan bergabung.
            Anda bisa menjadi anggota beberapa komunitas sekaligus.
          </p>
        </div>

        {communities.length === 0 ? (
          <Card className="border-dashed border-slate-300">
            <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                <Search className="h-5 w-5" />
              </span>
              <div>
                <p className="font-heading text-sm font-bold text-slate-800">
                  Belum ada komunitas
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Komunitas yang dibuat host akan muncul di sini.
                </p>
              </div>
              <Link href="/tournament">
                <Button variant="outline" size="sm" className="text-xs">
                  Lihat Turnamen
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {communities.map((community) => (
              <Card
                key={community.id}
                className="flex h-full min-w-0 flex-col border-slate-200 transition-shadow hover:shadow-md"
              >
                <CardHeader className="flex-row items-start gap-3 space-y-0">
                  <CommunityLogo
                    src={community.logo_url}
                    name={community.name}
                    size="md"
                  />
                  {/* Nama komunitas boleh 2 baris di mobile: badge anggota
                      diletakkan sejajar kota agar nama tidak terpotong. */}
                  <div className="min-w-0 flex-1">
                    <CardTitle className="line-clamp-2 text-base leading-snug sm:truncate">
                      {community.name}
                    </CardTitle>
                    <div className="mt-1 flex items-center gap-2">
                      <CardDescription className="flex min-w-0 items-center gap-1 text-[11px]">
                        <MapPin className="h-3 w-3 shrink-0" />
                        <span className="truncate">{community.city || "Kota belum diisi"}</span>
                      </CardDescription>
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {community.member_count} anggota
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between gap-4">
                  <p className="line-clamp-3 text-xs leading-relaxed text-slate-600">
                    {community.description ||
                      "Komunitas ini belum menambahkan deskripsi."}
                  </p>
                  <Link href={`/communities/${community.id}`}>
                    <Button
                      variant="tennis"
                      size="sm"
                      className="w-full text-xs font-bold text-matchpoin-navy"
                    >
                      Lihat Komunitas
                    </Button>
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}