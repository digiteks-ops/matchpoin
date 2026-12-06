import Link from "next/link";
import { ArrowLeft, ArrowRight, ClipboardList, Link2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageHost } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { listHostCommunities } from "@/lib/supabase/community-service";
import { createClient } from "@/lib/supabase/server";
import { DEFAULT_CITY_NAME, DEFAULT_PROVINCE } from "@/lib/constants/location";
import { HostMatchWizard } from "./HostMatchWizard";

export const dynamic = "force-dynamic";

interface CityOption {
  id: string;
  name: string;
  province: string;
}

export default async function CreateHostMatchPage() {
  const session = await requirePageHost("/host/matches/new");
  const hostId = session.user.id;

  const [communities, cities] = await Promise.all([
    listHostCommunities(hostId).catch((error) => {
      logError("host.match.new.communities", error, { hostId });
      return [];
    }),
    (async () => {
      const supabase = createClient();
      const { data, error } = await supabase
        .from("cities")
        .select("id, name, province")
        .eq("is_active", true)
        .order("name", { ascending: true });
      if (error) {
        logError("host.match.new.cities", error, { hostId });
        return [];
      }
      return (data ?? []) as CityOption[];
    })(),
  ]);

  // Lokasi bawaan mengikuti kota default platform agar host tidak perlu memilih
  // ulang saat membuat pertandingan rutin di kota yang sama.
  const provinceNames = Array.from(new Set(cities.map((city) => city.province).filter(Boolean)));
  const defaultProvince = provinceNames.includes(DEFAULT_PROVINCE)
    ? DEFAULT_PROVINCE
    : provinceNames[0] ?? "";
  const defaultCity =
    cities.find(
      (city) =>
        city.province === defaultProvince &&
        city.name.toLowerCase() === DEFAULT_CITY_NAME.toLowerCase()
    )?.name ?? "";

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-6 px-4 sm:px-6">
        <div className="flex items-center justify-between">
          <Link
            href="/host"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Dasbor Host
          </Link>
          <span className="text-xs text-slate-400">
            {communities.length > 0
              ? `${communities.length} komunitas dikelola`
              : "Host komunitas"}
          </span>
        </div>

        <div>
          <h1 className="font-heading text-3xl font-extrabold tracking-tight text-slate-900">
            Buat Pertandingan
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Hanya host komunitas yang dapat membuat pertandingan. Pemain lain bergabung
            dengan mengajukan slot pada pertandingan terbuka.
          </p>
        </div>

        <HostMatchWizard
          communities={communities.map((community) => ({
            id: community.id,
            name: community.name,
          }))}
          cities={cities.map((city) => ({
            id: city.id,
            name: city.name,
            province: city.province,
          }))}
          defaultProvince={defaultProvince}
          defaultCity={defaultCity}
          currentUserId={hostId}
          isHost
        />

        <div className="space-y-3 pt-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Format lain
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                  <li>• Jadwal seimbang dan jumlah bermain merata</li>
                  <li>• Skor per match dengan kategori otomatis</li>
                  <li>• Submit semua match dalam satu kali klik</li>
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
                <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-100">
                  <Link2 className="h-4 w-4 text-emerald-700" />
                </div>
                <CardTitle className="text-lg">Mexicano Pasangan Tetap</CardTitle>
                <CardDescription className="text-xs">
                  Format ganda dengan pasangan yang dikunci sepanjang sesi. Pemain
                  tanpa pasangan tetap ikut rotasi seperti biasa.
                </CardDescription>
              </CardHeader>
              <CardContent className="mt-auto flex flex-col gap-3">
                <ul className="space-y-1.5 text-[11px] text-slate-500">
                  <li>• Kunci dua pemain agar selalu bermain bersama</li>
                  <li>• Rotasi istirahat tetap adil per pasangan</li>
                  <li>• Cocok untuk liga pasangan atau sparring rutin</li>
                </ul>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="w-full gap-1.5 border-emerald-200 font-bold text-emerald-800 hover:bg-emerald-50"
                >
                  <Link href="/host/matches/mexicano?pairs=1">
                    Buat Pasangan Tetap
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
                <CardTitle className="text-lg">Catat Hasil</CardTitle>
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
    </div>
  );
}
