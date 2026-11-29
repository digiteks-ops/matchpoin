import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/supabase-session";
import { logError } from "@/lib/errors";
import { getMatchResult, hydrateMatchResultPhotos } from "@/lib/services/rating-service";
import { getMatchResultContext } from "@/lib/supabase/competition-service";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { hasRole } from "@/lib/auth/roles";
import { signAssetReadUrl } from "@/lib/storage/supabase";

export const dynamic = "force-dynamic";

/**
 * Foto lama (sebelum bucket privat) tersimpan sebagai URL publik absolut.
 * Biarkan apa adanya agar hasil lama tetap tampil; object key baru ditandatangani.
 */
async function signResultPhotoUrls(urls: string[]): Promise<string[]> {
  const signed = await Promise.all(
    urls.map(async (url) => {
      if (/^https?:\/\//i.test(url)) return url;
      try {
        return await signAssetReadUrl(url);
      } catch {
        return null;
      }
    })
  );
  return signed.filter((url): url is string => Boolean(url));
}

export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const user = await getCurrentUser();
  if (!user?.id) {
    return NextResponse.json({ success: false, message: "Harus login." }, { status: 401 });
  }

  try {
    const [result, match, rolesResult] = await Promise.all([
      getMatchResult(params.id),
      getMatchResultContext(user.id, params.id),
      getUserRoles(user.id).catch((error) => {
        logError("match.result.roles", error, { matchId: params.id, userId: user.id });
        return [] as Awaited<ReturnType<typeof getUserRoles>>;
      }),
    ]);

    // Foto bukti privat: hanya peserta (match context bukan null), admin, atau
    // host yang menerima signed URL. Pengunjung lain melihat skor tanpa foto.
    const privileged =
      Boolean(match) || hasRole(rolesResult, "admin") || hasRole(rolesResult, "host");
    const hydrated = privileged ? await hydrateMatchResultPhotos(result) : result;

    return NextResponse.json({
      success: true,
      match,
      result: hydrated
        ? {
            ...hydrated,
            photoUrls: await signResultPhotoUrls(hydrated.photoUrls),
          }
        : null,
    });
  } catch (error) {
    logError("match.result.get", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal memuat hasil pertandingan." },
      { status: 500 }
    );
  }
}
