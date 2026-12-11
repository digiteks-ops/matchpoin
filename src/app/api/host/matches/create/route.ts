import { NextResponse } from "next/server";
import { getSupabaseSession } from "@/lib/auth/supabase-auth";
import { hasRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import { trackEvent, ANALYTICS_EVENTS } from "@/lib/analytics";
import { createOpenMatch } from "@/lib/services/match-service";
import {
  HOST_ROLES,
  MATCH_GENDERS,
  MATCH_KINDS,
  buildMatchDates,
  normalizeRepeatOptions,
  validateHostMatchOptions,
} from "@/lib/matches/host-match-core.mjs";
import {
  HOST_ROLE_LABELS,
  MATCH_GENDER_LABELS,
  MATCH_KIND_LABELS,
  categoryForHostMatch,
  type HostRole,
  type MatchGender,
  type MatchKind,
} from "@/lib/matches/constants";
import { sendMatchFinderInvitations } from "@/lib/services/match-finder-service";

export const dynamic = "force-dynamic";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Pembuatan pertandingan terpadu (wizard).
 *
 * Semua pengguna terautentikasi dapat membuat pertandingan lewat rute ini.
 * Kepemilikan komunitas tetap divalidasi di `resolveMatchCommunityId` sehingga
 * hanya host komunitas tersebut yang dapat memasang komunitas pada pertandingan.
 */
export async function POST(request: Request) {
  const session = await getSupabaseSession();
  if (!session.user?.id) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk membuat pertandingan." },
      { status: 401 }
    );
  }
  const hostId = session.user.id;

  // Rate limit (audit Phase 1): cegah spam pembuatan pertandingan.
  const limited = await enforceRateLimit(`match-create:${hostId}`, 5, 600);
  if (limited) return limited;

  let isAdmin = false;
  try {
    isAdmin = hasRole(await getUserRoles(hostId), "admin");
  } catch (error) {
    logError("host.match.create.roles", error, { hostId });
  }

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const title = text(payload.title);
  const courtName = text(payload.courtName);
  const courtTbd = payload.courtTbd === true;
  // Biaya pertemuan per pemain (rupiah). Kosong/negatif/pecahan diabaikan.
  const rawMeetFee = payload.meetFeePerPlayer;
  const meetFeeNumber =
    typeof rawMeetFee === "number"
      ? rawMeetFee
      : rawMeetFee === null || rawMeetFee === undefined || String(rawMeetFee).trim() === ""
        ? Number.NaN
        : Number(String(rawMeetFee).trim());
  const meetFeePerPlayer =
    Number.isInteger(meetFeeNumber) && meetFeeNumber >= 0 ? meetFeeNumber : null;
  const matchDate = text(payload.matchDate);
  const startTime = text(payload.startTime);
  const endTime = text(payload.endTime);

  if (title.length < 3) {
    return NextResponse.json(
      { success: false, message: "Judul pertandingan minimal 3 karakter." },
      { status: 400 }
    );
  }
  if (!courtTbd && courtName.length < 2) {
    return NextResponse.json(
      { success: false, message: "Nama lapangan minimal 2 karakter." },
      { status: 400 }
    );
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(matchDate)) {
    return NextResponse.json(
      { success: false, message: "Tanggal pertandingan tidak valid." },
      { status: 400 }
    );
  }
  if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime)) {
    return NextResponse.json(
      { success: false, message: "Jam mulai dan jam selesai wajib diisi." },
      { status: 400 }
    );
  }

  const matchKind = text(payload.matchKind) as MatchKind;
  if (!MATCH_KINDS.includes(matchKind)) {
    return NextResponse.json(
      { success: false, message: "Jenis pertandingan tidak valid." },
      { status: 400 }
    );
  }
  const gender = (text(payload.gender) || "any") as MatchGender;
  if (!MATCH_GENDERS.includes(gender)) {
    return NextResponse.json(
      { success: false, message: "Batas gender pertandingan tidak valid." },
      { status: 400 }
    );
  }
  const hostRole = (text(payload.hostRole) || "host_and_play") as HostRole;
  if (!HOST_ROLES.includes(hostRole)) {
    return NextResponse.json(
      { success: false, message: "Peran host tidak valid." },
      { status: 400 }
    );
  }

  // Mode Fix Partner: host mengunci beberapa pasangan pemain. Pasangan yang
  // tidak valid dibuang di sini; aturan lengkap divalidasi di lapisan roster.
  const fixedPartnerPairs: string[][] = [];
  if (Array.isArray(payload.fixedPartnerPairs)) {
    for (const entry of payload.fixedPartnerPairs as unknown[]) {
      if (!Array.isArray(entry) || entry.length < 2) continue;
      const a = text(entry[0]);
      const b = text(entry[1]);
      if (!a || !b || a === b) continue;
      fixedPartnerPairs.push([a, b]);
    }
  }
  const usesFixedPairs = fixedPartnerPairs.length > 0 && matchKind === "double";
  const lockedPairIds = new Set<string>();
  for (const pair of fixedPartnerPairs) {
    for (const id of pair) lockedPairIds.add(id);
  }
  const lockedPlayerCount = usesFixedPairs
    ? Math.max(
        0,
        lockedPairIds.size - (hostRole === "host_only" ? 0 : lockedPairIds.has(hostId) ? 1 : 0)
      )
    : 0;

  let options;
  try {
    options = validateHostMatchOptions({
      matchKind,
      gender,
      hostRole,
      fixedPartner: payload.fixedPartner === true && !usesFixedPairs,
      lockedPlayerCount,
      minRating: payload.minRating,
      maxRating: payload.maxRating,
      openSlots: payload.openSlots,
      format: payload.format === "mexicano" ? "mexicano" : "standard",
      isPrivate: payload.isPrivate === true,
      matchFinder: payload.matchFinder === true,
      repeat: payload.repeat,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Pilihan pertandingan tidak valid."),
      },
      { status: 400 }
    );
  }

  const repeat = normalizeRepeatOptions(payload.repeat);
  let occurrenceDates: string[] = [matchDate];
  try {
    occurrenceDates =
      repeat.occurrences > 1 ? buildMatchDates(matchDate, repeat) : [matchDate];
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Jadwal berulang tidak valid."),
      },
      { status: 400 }
    );
  }

  const cleanIds = (value: unknown): string[] =>
    Array.isArray(value)
      ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];

  const explicitTeam1 = isAdmin ? cleanIds(payload.team1UserIds) : [];
  const explicitTeam2 = isAdmin ? cleanIds(payload.team2UserIds) : [];
  const usesExplicitTeams = explicitTeam1.length > 0 || explicitTeam2.length > 0;
  const inviteOpponent = !usesExplicitTeams && payload.inviteOpponent === true;

  // Kategori tersimpan diturunkan dari jenis + gender agar kapasitas dan label
  // daftar pertandingan tetap konsisten dengan pilihan pembuat.
  const category = categoryForHostMatch(options.matchKind, options.gender);
  const kindLabel = MATCH_KIND_LABELS[options.matchKind] ?? "Pertandingan";
  const isPrivateMatch =
    payload.matchType === "private" || payload.isPrivate === true || inviteOpponent || usesExplicitTeams;
  const matchTypeForCreate = inviteOpponent || usesExplicitTeams ? "private" : "open";

  try {
    const matchId = await createOpenMatch(hostId, {
      title,
      description: text(payload.description) || undefined,
      courtName,
      courtTbd,
      meetFeePerPlayer,
      province: text(payload.province) || undefined,
      cityName: text(payload.cityName) || undefined,
      matchDate,
      startTime,
      endTime,
      category,
      matchType: matchTypeForCreate,
      isPrivate: isPrivateMatch,
      umpireOption: payload.umpireOption === "dengan_wasit" ? "dengan_wasit" : "tanpa_wasit",
      minRating: options.minRating ?? undefined,
      maxRating: options.maxRating ?? undefined,
      level: text(payload.level) || "all",
      openSlots: matchTypeForCreate === "open" ? options.openSlots : undefined,
      communityId: isAdmin ? undefined : text(payload.communityId) || undefined,
      matchKind: options.matchKind,
      gender: options.gender,
      hostRole: options.hostRole,
      format: options.format,
      matchFinder: matchTypeForCreate === "open" ? options.matchFinder : false,
      repeat,
      inviteOpponent,
      fixedPartner: payload.fixedPartner === true && !inviteOpponent && !usesExplicitTeams,
      fixedPartnerPairs:
        usesFixedPairs && !inviteOpponent && !usesExplicitTeams ? fixedPartnerPairs : undefined,
      partnerUserId:
        inviteOpponent || (payload.fixedPartner === true && !usesExplicitTeams)
          ? text(payload.partnerUserId) || undefined
          : undefined,
      opponentUserId: inviteOpponent ? text(payload.opponentUserId) || undefined : undefined,
      opponentPartnerUserId: inviteOpponent
        ? text(payload.opponentPartnerUserId) || undefined
        : undefined,
      team1UserIds: usesExplicitTeams ? explicitTeam1 : undefined,
      team2UserIds: usesExplicitTeams ? explicitTeam2 : undefined,
    });

    void trackEvent(ANALYTICS_EVENTS.MATCH_CREATED, {
      userId: hostId,
      properties: { matchId, matchType: matchTypeForCreate, source: "host.matches.create" },
    });

    // "Carikan Sparring": undang otomatis pemain yang MPR-nya di dalam rentang.
    let invited = 0;
    if (matchTypeForCreate === "open" && options.matchFinder) {
      try {
        const result = await sendMatchFinderInvitations({
          matchId,
          creatorId: hostId,
          minRating: options.minRating,
          maxRating: options.maxRating,
          gender: options.gender,
        });
        invited = result.created;
      } catch (inviteError) {
        logError("host.match.create.match_finder", inviteError, { matchId, hostId });
      }
    }

    return NextResponse.json({
      success: true,
      matchId,
      created: occurrenceDates.length,
      invited,
      message:
        occurrenceDates.length > 1
          ? `${kindLabel} dibuat untuk ${occurrenceDates.length} pertemuan.`
          : `${kindLabel} berhasil dibuat.`,
      summary: {
        matchKind: kindLabel,
        gender: MATCH_GENDER_LABELS[options.gender],
        hostRole: HOST_ROLE_LABELS[options.hostRole],
        dates: occurrenceDates,
      },
    });
  } catch (error) {
    logError("host.match.create.route", error, { hostId, courtName });
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Pertandingan gagal dibuat."),
      },
      { status: 400 }
    );
  }
}
