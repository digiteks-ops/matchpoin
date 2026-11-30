import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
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
 * Pembuatan pertandingan oleh host (Phase 2).
 *
 * Pemain biasa tidak dapat memakai route ini: `requireApiRole("host")` menolak
 * mereka sebelum input dibaca. Urutan isian form mengikuti spesifikasi host:
 * komunitas (opsional) → jenis → jadwal & lapangan → slot → privasi → rentang
 * MPR → gender → pengulangan → peran host, ditambah opsi "Carikan Lawan".
 */
export async function POST(request: Request) {
  const guard = await requireApiRole("host");
  if (guard instanceof NextResponse) return guard;
  const hostId = guard.session.user.id;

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
  const matchDate = text(payload.matchDate);
  const startTime = text(payload.startTime);
  const endTime = text(payload.endTime);

  if (title.length < 3) {
    return NextResponse.json(
      { success: false, message: "Judul pertandingan minimal 3 karakter." },
      { status: 400 }
    );
  }
  if (courtName.length < 2) {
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

  let options;
  try {
    options = validateHostMatchOptions({
      matchKind,
      gender,
      hostRole,
      minRating: payload.minRating,
      maxRating: payload.maxRating,
      openSlots: payload.openSlots,
      isPrivate: payload.isPrivate === true,
      matchFinder: payload.matchFinder === true,
      repeat: payload.repeat,
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Pilihan pertandingan tidak valid.",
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
        message: error instanceof Error ? error.message : "Jadwal berulang tidak valid.",
      },
      { status: 400 }
    );
  }

  // Kategori tersimpan diturunkan dari jenis + gender agar kapasitas dan label
  // daftar pertandingan tetap konsisten dengan pilihan host.
  const category = categoryForHostMatch(options.matchKind, options.gender);
  const kindLabel = MATCH_KIND_LABELS[options.matchKind] ?? "Pertandingan";
  // Pertandingan host selalu membuka slot: pemain mengisi lewat permohonan atau
  // undangan. Privasi disimpan terpisah (`isPrivate`) agar pertandingan privat
  // tidak tampil di daftar terbuka tanpa kehilangan slot.
  const isPrivateMatch = payload.matchType === "private";

  try {
    const matchId = await createOpenMatch(hostId, {
      title,
      description: text(payload.description) || undefined,
      courtName,
      province: text(payload.province) || undefined,
      cityName: text(payload.cityName) || undefined,
      matchDate,
      startTime,
      endTime,
      category,
      // Selalu `open` agar slot dapat diajukan/diisi pemain; privasi diatur
      // lewat `isPrivate` di bawah.
      matchType: "open",
      isPrivate: isPrivateMatch,
      umpireOption: payload.umpireOption === "dengan_wasit" ? "dengan_wasit" : "tanpa_wasit",
      minRating: options.minRating ?? undefined,
      maxRating: options.maxRating ?? undefined,
      level: text(payload.level) || "all",
      openSlots: options.openSlots,
      communityId: text(payload.communityId) || undefined,
      matchKind: options.matchKind,
      gender: options.gender,
      hostRole: options.hostRole,
      matchFinder: options.matchFinder,
      repeat,
    });

    // "Carikan Lawan": undang otomatis pemain yang MPR-nya di dalam rentang.
    let invited = 0;
    if (options.matchFinder) {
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
        message: error instanceof Error ? error.message : "Pertandingan gagal dibuat.",
      },
      { status: 400 }
    );
  }
}
