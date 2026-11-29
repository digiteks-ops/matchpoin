import Link from "next/link";
import { ArrowLeft, ArrowRight, ClipboardList, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageHost } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { getHostCommunity } from "@/lib/supabase/community-service";

export const dynamic = "force-dynamic";

export default async function CreateHostMatchPage() {
  const session = await requirePageHost("/host/matches/new");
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

        <div className="grid gap-4 sm:grid-cols-2">
          <Card className="flex flex-col border-slate-200">
            <CardHeader className="pb-3">
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-matchpoin-tennis/15">
                <Sparkles className="h-4 w-4 text-matchpoin-navy" />
              </div>
              <CardTitle className="text-lg">Mexicano</CardTitle>
              <CardDescription className="text-xs">
                Format ganda 2 vs 2 atau tunggal 1 vs 1. Pilih pemain terdaftar
                MATCHPOIN, atur total match, lalu catat semua skor sekaligus.
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex flex-col gap-3">
              <ul className="space-y-1.5 text-[11px] text-slate-500">
                <li>â€¢ Jadwal seimbang dan jumlah bermain merata</li>
                <li>â€¢ Skor per match dengan kategori otomatis</li>
                <li>â€¢ Submit semua match dalam satu kali klik</li>
              </ul>
              <Button
                asChild
                variant="tennis"
                size="sm"
                className="w-full gap-1.5 font-bold text-matchpoin-navy"
              >
                <Link href="/host/matches/mexicano">
                  Buat Daftar Mexicano
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>

          <Card className="flex flex-col border-slate-200">
            <CardHeader className="pb-3">
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                <ClipboardList className="h-4 w-4 text-slate-600" />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-lg">Catat Hasil</CardTitle>
              </div>
              <CardDescription className="text-xs">
                Catat skor akhir pertandingan, lengkap dengan foto bukti untuk
                dikonfirmasi pemain. Hasil pertandingan langsung dihitung ke MPR.
              </CardDescription>
            </CardHeader>
            <CardContent className="mt-auto flex flex-col gap-3">
              <ul className="space-y-1.5 text-[11px] text-slate-500">
                <li>• Susun tim dan isi skor race to 6</li>
                <li>• Lampirkan foto bukti wajib</li>
                <li>• Hasil pertandingan memengaruhi MPR pemain</li>
              </ul>
              <Button asChild variant="outline" size="sm" className="w-full gap-1.5">
                <Link href="/host/matches/record">
                  Catat Hasil
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}