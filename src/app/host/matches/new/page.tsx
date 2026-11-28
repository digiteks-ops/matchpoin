import Link from "next/link";
import { ArrowLeft, ClipboardList, Sparkles, Swords } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { getHostCommunity } from "@/lib/supabase/community-service";

export const dynamic = "force-dynamic";

export default async function CreateHostMatchPage() {
  const session = await requirePageRole("host", "/host/matches/new");
  const hostId = session.user.id;

  const community = await getHostCommunity(hostId).catch((error) => {
    logError("host.match.new.community", error, { hostId });
    return null;
  });

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="container mx-auto max-w-3xl space-y-6 px-4 sm:px-6">
        <div className="flex items-center justify-between">
          <Link
            href="/host"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Dasbor Host
          </Link>
          {community && <span className="text-xs text-slate-400">{community.name}</span>}
        </div>

        <div>
          <h1 className="font-heading text-3xl font-extrabold tracking-tight text-slate-900">
            Buat Pertandingan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pilih format pertandingan yang ingin dijalankan komunitas Anda.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card className="border-slate-200">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Swords className="h-4 w-4 text-matchpoin-tennis" />
                Ajukan Slot
              </CardTitle>
              <CardDescription className="text-xs">
                Buat slot pertandingan dengan memilih lawan atau membukanya untuk
                pemain lain bergabung.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/matches/new" className="block">
                <Button variant="tennis" size="sm" className="w-full font-bold text-matchpoin-navy">
                  Ajukan Slot Pertandingan
                </Button>
              </Link>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-matchpoin-tennis" />
                Mexicano
              </CardTitle>
              <CardDescription className="text-xs">
                Format ganda 2 vs 2 atau tunggal 1 vs 1. Pilih pemain terdaftar
                MATCHPOIN, atur total match, dan skor bisa langsung dicatat.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/host/matches/mexicano" className="block">
                <Button variant="tennis" size="sm" className="w-full font-bold text-matchpoin-navy">
                  Buat Daftar Mexicano
                </Button>
              </Link>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardList className="h-4 w-4 text-matchpoin-tennis" />
                Catat Hasil Presisi
              </CardTitle>
              <CardDescription className="text-xs">
                Catat skor akhir pertandingan secara presisi, lengkap dengan foto bukti
                untuk dikonfirmasi pemain.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/host/matches/record" className="block">
                <Button variant="outline" size="sm" className="w-full">
                  Catat Hasil Presisi
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}