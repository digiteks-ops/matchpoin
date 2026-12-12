import { notFound } from "next/navigation";
import nextDynamic from "next/dynamic";
import { createClient } from "@/lib/supabase/server";
import { getMatchDetail } from "@/lib/services/match-service";
import {
  getMatchRatingChanges,
  getMatchResult,
  hydrateMatchResultPhotos,
} from "@/lib/services/rating-service";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import {
  listHostCommunities,
  resolveMatchShareReferralCode,
} from "@/lib/supabase/community-service";
import { getActiveCities } from "@/lib/supabase/public-player-service";
import {
  isReferralCode,
  normalizeReferralCode,
} from "@/lib/referral/referral-core.mjs";
import { logError } from "@/lib/errors";
import { getPlayerWhatsappNumber } from "@/lib/notifications/whatsapp-service";
import {
  buildJoinRequestMessage,
  whatsappChatUrl,
} from "@/lib/notifications/whatsapp-core.mjs";
import { PageSkeleton } from "@/components/ui/page-skeleton";
import type { ViewerInfo } from "@/components/matches/match-detail-client";
import { SITE_URL } from "@/lib/site-config";

// Heavy interactive detail view is split into its own chunk.
const MatchDetailClient = nextDynamic(
  () =>
    import("@/components/matches/match-detail-client").then((mod) => mod.MatchDetailClient),
  { loading: () => <PageSkeleton variant="detail" /> }
);

export const dynamic = "force-dynamic";

export default async function MatchDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { created?: string; ref?: string; join?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const match = await getMatchDetail(params.id);
  if (!match) notFound();

  const result = await getMatchResult(params.id);

  let viewer: ViewerInfo = {
    id: user?.id ?? null,
    isParticipant: false,
    isOrganizer: false,
    isPending: false,
    isInvited: false,
    inviteId: null,
    team: null,
    isAdmin: false,
    isHost: false,
    hostWhatsappUrl: null,
  };

  if (user) {
    const confirmed = match.participants.find((p) => p.userId === user.id);
    const pending = match.pendingRequests.find((p) => p.userId === user.id);
    const invited = match.invitedPlayers.find((p) => p.userId === user.id);
    const participant = confirmed ?? pending ?? invited;
    const isOrganizer = match.organizerId === user.id;
    let isAdmin = false;
    let isHost = false;
    try {
      const roles = await getUserRoles(user.id);
      isAdmin = roles.includes("admin") || roles.includes("super_admin");
      isHost = roles.includes("host");
    } catch {
      isAdmin = false;
      isHost = false;
    }

    // Nomor host hanya dibuka untuk pemohon yang masih menunggu atau pemain
    // yang sudah diterima. Pengunjung biasa tidak pernah menerima nomor ini.
    let hostWhatsappUrl: string | null = null;
    if (!isOrganizer && (confirmed || pending)) {
      const hostNumber = await getPlayerWhatsappNumber(match.organizerId);
      if (hostNumber) {
        hostWhatsappUrl = whatsappChatUrl(
          hostNumber,
          buildJoinRequestMessage({
            playerName: participant?.fullName ?? null,
            matchTitle: match.title,
            matchDate: match.matchDate,
            startTime: match.startTime,
            courtName: match.courtName,
            appUrl: SITE_URL,
            matchId: match.id,
          })
        );
      }
    }

    viewer = {
      id: user.id,
      isParticipant: Boolean(confirmed),
      isOrganizer,
      isPending: Boolean(pending),
      isInvited: Boolean(invited),
      inviteId: invited?.id ?? null,
      team: participant?.team ?? null,
      isAdmin,
      isHost,
      hostWhatsappUrl,
    };
  }

  // Foto bukti privat: hanya peserta, penyelenggara, host, dan admin yang
  // menerima signed URL. Pengunjung biasa melihat hasil tanpa foto.
  const canSeePhotos = Boolean(
    viewer.id && (viewer.isParticipant || viewer.isOrganizer || viewer.isAdmin || viewer.isHost)
  );
  const resultForViewer = canSeePhotos
    ? await hydrateMatchResultPhotos(result)
    : result
    ? { ...result, signedPhotoUrls: [] }
    : null;

  const ratingChanges =
    result?.status === "confirmed" ? await getMatchRatingChanges(params.id) : [];

  // Penyelenggara dapat memasang komunitas setelah pertandingan dibuat.
  let hostCommunities: Array<{ id: string; name: string }> = [];
  // Pilihan provinsi/kota untuk form edit pengaturan; hanya perlu untuk host.
  let cities: Array<{ name: string; province: string }> = [];
  if (user && match.organizerId === user.id) {
    try {
      hostCommunities = (await listHostCommunities(user.id)).map((community) => ({
        id: community.id,
        name: community.name,
      }));
    } catch (error) {
      logError("match.detail.communities", error, { matchId: match.id, userId: user.id });
    }
    try {
      cities = (await getActiveCities()).map((city) => ({
        name: city.name,
        province: city.province,
      }));
    } catch (error) {
      logError("match.detail.cities", error, { matchId: match.id, userId: user.id });
    }
  }

  // Tautan berbagi pertandingan membawa referral komunitas penyelenggara.
  // Kode yang sudah terbawa di URL dipertahankan bila laga belum punya
  // komunitas, supaya atribusi tidak hilang saat tautan diteruskan.
  let shareReferralCode: string | null = null;
  try {
    shareReferralCode = await resolveMatchShareReferralCode({
      communityId: match.communityId,
      organizerId: match.organizerId,
    });
  } catch (error) {
    logError("match.detail.referral", error, { matchId: match.id });
  }
  if (!shareReferralCode) {
    const incoming = normalizeReferralCode(searchParams?.ref);
    if (isReferralCode(incoming)) shareReferralCode = incoming;
  }

  return (
    <MatchDetailClient
      match={match}
      result={resultForViewer}
      viewer={viewer}
      ratingChanges={ratingChanges}
      justCreated={searchParams?.created === "1"}
      hostCommunities={hostCommunities}
      cities={cities}
      shareReferralCode={shareReferralCode}
      autoRequest={searchParams?.join === "1"}
    />
  );
}
