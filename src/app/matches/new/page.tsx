import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { hasRole } from "@/lib/auth/roles";
import { listHostCommunities } from "@/lib/supabase/community-service";
import { DEFAULT_CITY_NAME, DEFAULT_PROVINCE } from "@/lib/constants/location";
import { logError } from "@/lib/errors";
import { MatchWizard, type CityOption, type CommunityOption } from "@/components/matches/match-wizard";
import { VALID_CATEGORIES, type MatchCategory } from "@/lib/matches/constants";

export const dynamic = "force-dynamic";

export default async function NewMatchPage({
  searchParams,
}: {
  searchParams: { invite?: string; category?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const inviteUserId = typeof searchParams.invite === "string" ? searchParams.invite : undefined;
  // Shortcut dari leaderboard liga membawa kategori peserta supaya mode
  // tunggal/ganda langsung sesuai kategori yang diikuti.
  const requestedCategory =
    typeof searchParams.category === "string" ? searchParams.category : undefined;
  const initialCategory =
    requestedCategory && VALID_CATEGORIES.includes(requestedCategory as MatchCategory)
      ? (requestedCategory as MatchCategory)
      : undefined;

  let isAdmin = false;
  let isHost = false;
  if (user?.id) {
    try {
      const roles = await getUserRoles(user.id);
      isAdmin = hasRole(roles, "admin");
      isHost = hasRole(roles, "host");
    } catch {
      isAdmin = false;
      isHost = false;
    }
  }

  const [citiesResult, communities, inviteProfileResult] = await Promise.all([
    supabase
      .from("cities")
      .select("id, name, province")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    user?.id && isHost
      ? listHostCommunities(user.id).catch((error) => {
          logError("matches.new.communities", error, { userId: user.id });
          return [];
        })
      : Promise.resolve([]),
    inviteUserId
      ? supabase
          .from("player_profiles")
          .select("display_name")
          .eq("user_id", inviteUserId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const options: CityOption[] = (citiesResult.data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    province: c.province,
  }));

  const provinceNames = Array.from(new Set(options.map((city) => city.province).filter(Boolean)));
  const defaultProvince = provinceNames.includes(DEFAULT_PROVINCE)
    ? DEFAULT_PROVINCE
    : provinceNames[0] ?? "";
  const defaultCity =
    options.find(
      (city) =>
        city.province === defaultProvince &&
        city.name.toLowerCase() === DEFAULT_CITY_NAME.toLowerCase()
    )?.name ?? "";

  const communityOptions: CommunityOption[] = communities.map((c) => ({
    id: c.id,
    name: c.name,
  }));

  const inviteName = inviteProfileResult.data?.display_name ?? undefined;

  return (
    <div className="flex-1 bg-slate-50 py-4 md:py-12">
      <div className="page-shell space-y-4 md:space-y-6 px-4 sm:px-6">
        <div className="flex items-center justify-between">
          <Link
            href={inviteUserId ? `/players/${inviteUserId}` : "/matches"}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {inviteUserId ? "Kembali ke Profil Pemain" : "Kembali ke Pertandingan"}
          </Link>
          <span className="text-xs text-slate-400">
            {isHost && communityOptions.length > 0
              ? `${communityOptions.length} komunitas dikelola`
              : "Atur jadwal sparringmu"}
          </span>
        </div>

        <div>
          <h1 className="font-heading text-3xl font-extrabold tracking-tight text-slate-900">
            {inviteUserId ? "Ajak Sparring" : "Buat Pertandingan"}
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {inviteUserId
              ? "Tentukan jadwal dan lokasi lapangan, lalu ajakan sparring dikirim otomatis."
              : "Tentukan jenis, mode, lokasi, dan jadwal. Pemain lain dapat melihat dan mengajukan diri."}
          </p>
        </div>

        <MatchWizard
          communities={communityOptions}
          cities={options}
          defaultProvince={defaultProvince}
          defaultCity={defaultCity}
          currentUserId={user?.id ?? ""}
          isHost={isHost}
          isAdmin={isAdmin}
          inviteUserId={inviteUserId}
          inviteName={inviteName}
          initialCategory={initialCategory}
        />
      </div>
    </div>
  );
}
