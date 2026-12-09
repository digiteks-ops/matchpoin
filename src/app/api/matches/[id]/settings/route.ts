import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { updateMatchSettings } from "@/lib/services/match-service";
import { logError, safeApiErrorMessage } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * Ubah pengaturan pertandingan setelah dibuat (khusus penyelenggara).
 *
 * Form yang sama dengan wizard pembuatan match: judul, jadwal, lokasi, rentang
 * MPR rekomendasi, batas gender, privasi, dan slot yang dibuka. Hanya berlaku
 * selama pendaftaran masih dibuka dan bukan ajakan sparring.
 */
export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk mengubah pengaturan pertandingan." },
      { status: 401 }
    );
  }

  // Rate limit (audit Phase 1): cegah spam perubahan pengaturan.
  const limited = await enforceRateLimit(`match-settings:${user.id}`, 20, 600);
  if (limited) return limited;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const text = (value: unknown): string | undefined =>
    typeof value === "string" ? value.trim() : undefined;

  const optionalNumber = (value: unknown): number | string | null | undefined => {
    if (value === undefined) return undefined;
    if (value === null || value === "") return null;
    return typeof value === "number" ? value : text(value);
  };

  try {
    const result = await updateMatchSettings(params.id, user.id, {
      title: text(body.title) ?? "",
      description: body.description === undefined ? undefined : text(body.description) ?? "",
      matchDate: text(body.matchDate) ?? "",
      startTime: text(body.startTime) ?? "",
      endTime: text(body.endTime) ?? "",
      courtName: text(body.courtName) ?? "",
      province: text(body.province) ?? "",
      cityName: text(body.cityName) ?? "",
      minRating: optionalNumber(body.minRating),
      maxRating: optionalNumber(body.maxRating),
      gender: text(body.gender),
      matchKind: text(body.matchKind),
      isPrivate: body.isPrivate === undefined ? undefined : body.isPrivate === true,
      openSlots: optionalNumber(body.openSlots),
      communityId: body.communityId === undefined ? undefined : text(body.communityId) ?? null,
    });

    return NextResponse.json({
      success: true,
      message: "Pengaturan pertandingan disimpan.",
      ...result,
    });
  } catch (error) {
    logError("match.settings.update", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message: safeApiErrorMessage(error, "Gagal menyimpan pengaturan pertandingan."),
      },
      { status: 400 }
    );
  }
}