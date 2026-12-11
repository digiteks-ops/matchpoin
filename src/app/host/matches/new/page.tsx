import Link from "next/link";
import { ArrowLeft } from "lucide-react";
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
      </div>
    </div>
  );
}
