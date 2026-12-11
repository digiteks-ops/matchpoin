import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { HostRecordMatchForm, type HostRecordCandidate } from "@/components/matches/host-record-match-form";
import { requirePageHost } from "@/lib/auth/guards";
import { hasRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { logError } from "@/lib/errors";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getHostCommunity, listCommunityMembers } from "@/lib/supabase/community-service";
import { getPlayerRatings } from "@/lib/players/player-rating-lookup";
import { DEFAULT_CITY_NAME, DEFAULT_PROVINCE } from "@/lib/constants/location";

export const dynamic = "force-dynamic";

interface CityOption {
  id: string;
  name: string;
  province: string;
}

export default async function RecordHostMatchPage() {
  const session = await requirePageHost("/host/matches/record");
  const hostId = session.user.id;

  // Admin dan Super Admin bebas mencatat pemain mana pun, termasuk di luar
  // komunitas. Host biasa tetap dibatasi ke anggota komunitasnya sendiri.
  const roles = await getUserRoles(hostId).catch((error) => {
    logError("host.match.record.roles", error, { hostId });
    return [] as Awaited<ReturnType<typeof getUserRoles>>;
  });
  const isAdmin = hasRole(roles, "admin");

  const community = await getHostCommunity(hostId).catch((error) => {
    logError("host.match.record.community", error, { hostId });
    return null;
  });

  if (!community && !isAdmin) {
    return (
      <div className="flex-1 bg-slate-50 py-8">
        <div className="page-shell px-4 sm:px-6">
          <Link
            href="/host/matches/new"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Buat Pertandingan
          </Link>
          <Card className="mt-4 border-slate-200">
            <CardHeader>
              <CardTitle>Komunitas Belum Ada</CardTitle>
              <CardDescription>
                Buat komunitas terlebih dahulu. Pemain yang dapat dicatat berasal dari anggota komunitas Anda.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/jadi-host">
                <Button variant="tennis" className="font-bold text-matchpoin-navy">
                  Buat Komunitas
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const supabase = createClient();
  // Admin/Super Admin bebas memilih pemain mana pun. `public_players` menyembunyikan
  // akun admin dan profil privat, jadi lookup memakai service role agar seluruh
  // akun MATCHPOIN tersedia sebagai kandidat.
  const adminClient = isAdmin ? createAdminClient() : null;
  const [members, hostResult, citiesResult, allPlayers] = await Promise.all([
    community
      ? listCommunityMembers(community.id).catch((error) => {
          logError("host.match.record.members", error, { communityId: community.id });
          return [];
        })
      : Promise.resolve([]),
    supabase
      .from("users")
      .select("full_name, email")
      .eq("id", hostId)
      .maybeSingle(),
    supabase
      .from("cities")
      .select("id, name, province")
      .eq("is_active", true)
      .order("name", { ascending: true }),
    adminClient
      ? adminClient
          .from("users")
          .select("id, full_name, email")
          .order("full_name", { ascending: true })
          .limit(1000)
          .then(({ data, error }) => {
            if (error) {
              logError("host.match.record.players", error, { hostId });
              return [];
            }
            return (data ?? []).map((row) => ({
              id: row.id as string,
              name: (row.full_name as string | null) || (row.email as string | null) || "Pemain",
            }));
          })
      : Promise.resolve([]),
  ]);

  const cities = (citiesResult.error ? [] : citiesResult.data ?? []) as CityOption[];
  const provinceNames = Array.from(
    new Set(cities.map((city) => city.province).filter(Boolean))
  );
  const defaultProvince = provinceNames.includes(DEFAULT_PROVINCE)
    ? DEFAULT_PROVINCE
    : provinceNames[0] ?? "";
  const defaultCity =
    cities.find(
      (city) =>
        city.province === defaultProvince &&
        city.name.toLowerCase() === DEFAULT_CITY_NAME.toLowerCase()
    )?.name ?? "";

  const byId = new Map<string, string>();
  byId.set(
    hostId,
    hostResult.data?.full_name ||
      hostResult.data?.email ||
      community?.admin_name ||
      "Anda"
  );
  // Admin/Super Admin dapat memilih pemain mana pun yang terdaftar di MATCHPOIN.
  for (const player of allPlayers) {
    if (!byId.has(player.id)) {
      byId.set(player.id, player.name);
    }
  }
  for (const member of members) {
    if (!byId.has(member.user_id)) {
      byId.set(member.user_id, member.full_name || member.email || "Pemain");
    }
  }

  const ratingByUserId = new Map<string, number | null>();
  if (allPlayers.length > 0) {
    const playerRatings = await getPlayerRatings(allPlayers.map((player) => player.id));
    playerRatings.forEach((rating, userId) => {
      ratingByUserId.set(userId, rating);
    });
  }
  for (const member of members) {
    if (member.rating !== null) ratingByUserId.set(member.user_id, member.rating);
  }
  const hostRatings = await getPlayerRatings([hostId]);
  ratingByUserId.set(hostId, hostRatings.get(hostId) ?? null);

  const candidates: HostRecordCandidate[] = Array.from(byId, ([userId, name]) => ({
    userId,
    name,
    currentRating: ratingByUserId.get(userId) ?? null,
  })).sort((a, b) => {
    if (a.userId === hostId) return -1;
    if (b.userId === hostId) return 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-6 px-4 sm:px-6">
        <div className="flex items-center justify-between">
          <Link
            href="/host/matches/new"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Buat Pertandingan
          </Link>
          <span className="text-xs text-slate-400">
            {community?.name ?? "Super Admin"}
          </span>
        </div>

        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-heading text-3xl font-extrabold tracking-tight text-slate-900">
              Catat Hasil
            </h1>
          </div>
          <p className="mt-1 text-sm text-slate-600">
            {isAdmin
              ? "Pilih pemain mana pun yang terdaftar di MATCHPOIN, isi skor akhir, lalu kirim untuk dikonfirmasi pemain. Hasil yang dicatat memengaruhi MPR."
              : "Pilih pemain dari komunitas, isi skor akhir, lalu kirim untuk dikonfirmasi pemain. Hasil yang dicatat host memengaruhi MPR."}
          </p>
        </div>

        <HostRecordMatchForm
          hostId={hostId}
          candidates={candidates}
          cities={cities.map((city) => ({
            id: city.id,
            name: city.name,
            province: city.province,
          }))}
          defaultProvince={defaultProvince}
          defaultCity={defaultCity}
        />
      </div>
    </div>
  );
}