import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import {
  MexicanoScheduler,
  type MexicanoCandidate,
} from "@/components/matches/mexicano-scheduler";
import { requirePageHost } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  getHostCommunity,
  listCommunityMembers,
} from "@/lib/supabase/community-service";
import { getPublicPlayers } from "@/lib/supabase/public-player-service";
import { getPlayerRatings } from "@/lib/players/player-rating-lookup";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function HostMexicanoPage({
  searchParams,
}: {
  searchParams?: { [key: string]: string | string[] | undefined };
}) {
  // Pertahankan penanda pasangan tetap saat tamu diarahkan login, supaya
  // tautan langsung /host/matches/mexicano?pairs=1 tetap membuka mode itu
  // setelah sesi aktif.
  const fixedPartnerMode = searchParams?.pairs === "1";
  const session = await requirePageHost(
    fixedPartnerMode ? "/host/matches/mexicano?pairs=1" : "/host/matches/mexicano"
  );
  const hostId = session.user.id;

  const [community, players] = await Promise.all([
    getHostCommunity(hostId).catch((error) => {
      logError("host.mexicano.community", error, { hostId });
      return null;
    }),
    getPublicPlayers(500, "name").catch((error) => {
      logError("host.mexicano.players", error, { hostId });
      return [];
    }),
  ]);

  const supabase = createClient();
  const members = community
    ? await listCommunityMembers(community.id).catch((error) => {
        logError("host.mexicano.members", error, { communityId: community.id });
        return [];
      })
    : [];

  const hostResult = await supabase
    .from("users")
    .select("full_name, email")
    .eq("id", hostId)
    .maybeSingle();

  const hostRatings = await getPlayerRatings([hostId]);

  const byId = new Map<string, MexicanoCandidate>();
  byId.set(hostId, {
    userId: hostId,
    name:
      hostResult.data?.full_name ||
      hostResult.data?.email ||
      community?.admin_name ||
      "Anda",
    currentRating: hostRatings.get(hostId) ?? null,
  });
  for (const player of players) {
    byId.set(player.userId, {
      userId: player.userId,
      name: player.displayName,
      cityName: player.cityName,
      currentRating: player.currentRating,
    });
  }
  for (const member of members) {
    if (byId.has(member.user_id)) continue;
    byId.set(member.user_id, {
      userId: member.user_id,
      name: member.full_name || member.email || "Pemain",
      currentRating: member.rating,
    });
  }

  const candidates = Array.from(byId.values()).sort((a, b) => {
    if (a.userId === hostId) return -1;
    if (b.userId === hostId) return 1;
    return a.name.localeCompare(b.name);
  });

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-6">
        <div className="flex items-center justify-between gap-3">
          <Link
            href="/host/matches/new"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Buat Pertandingan
          </Link>
          {community && <span className="text-xs text-slate-400">{community.name}</span>}
        </div>

        <div>
          <h1 className="font-heading text-3xl font-extrabold tracking-tight text-slate-900">
            Mexicano
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pilih pemain yang terdaftar di MATCHPOIN, pilih mode, lalu tentukan total
            match. Jadwal seimbang dibuat otomatis dari rating pemain, dan skor
            setiap match bisa langsung dicatat.
          </p>
        </div>

        <MexicanoScheduler
          candidates={candidates}
          hostId={hostId}
          initialFixedPartnerMode={fixedPartnerMode}
        />
      </div>
    </div>
  );
}