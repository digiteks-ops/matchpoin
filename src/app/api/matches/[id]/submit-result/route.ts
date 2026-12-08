import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { submitMatchResult } from "@/lib/services/rating-service";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { hasRole } from "@/lib/auth/roles";
import { logError, safeApiErrorMessage } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json(
      { success: false, message: "Anda harus masuk untuk mengirim hasil pertandingan." },
      { status: 401 }
    );
  }

  let payload: {
    team1Score?: number;
    team2Score?: number;
    winnerTeam?: number;
    photoProofPaths?: string[];
    photoUrls?: string[];
    photoConfirmed?: boolean;
  };
  try {
    payload = (await request.json()) as typeof payload;
  } catch {
    return NextResponse.json(
      { success: false, message: "Payload tidak valid JSON." },
      { status: 400 }
    );
  }

  if (
    typeof payload.team1Score !== "number" ||
    typeof payload.team2Score !== "number" ||
    (payload.winnerTeam !== 1 && payload.winnerTeam !== 2)
  ) {
    return NextResponse.json(
      { success: false, message: "Skor dan pemenang wajib diisi dengan benar." },
      { status: 400 }
    );
  }

  const photoProofPaths = Array.isArray(payload.photoProofPaths)
    ? payload.photoProofPaths.filter((p): p is string => typeof p === "string").slice(0, 3)
    : [];
  const photoUrls = Array.isArray(payload.photoUrls)
    ? payload.photoUrls.filter((u): u is string => typeof u === "string").slice(0, 6)
    : [];

  // Hanya verified host (role host) atau admin yang tidak wajib mengunggah foto.
  // Pemain biasa yang membuat pertandingan dan peserta lain tetap wajib foto
  // agar hasil pertandingan mudah diverifikasi.
  const [{ data: matchRow }, roles] = await Promise.all([
    supabase
      .from("matches")
      .select("organizer_id")
      .eq("id", params.id)
      .maybeSingle(),
    getUserRoles(user.id).catch(() => []),
  ]);
  const isOrganizer = matchRow?.organizer_id === user.id;
  const isVerifiedHost = hasRole(roles, "host");
  const isAdmin = hasRole(roles, "admin");
  const photoRequired = !isAdmin && !(isOrganizer && isVerifiedHost);

  if (photoRequired && photoProofPaths.length === 0 && photoUrls.length === 0) {
    return NextResponse.json(
      { success: false, message: "Foto bukti hasil pertandingan wajib diunggah sebelum mengirim hasil." },
      { status: 400 }
    );
  }

  // Checkbox "Saya konfirmasi foto sesuai ketentuan" ditegakkan di server juga,
  // bukan hanya dinonaktifkan di UI.
  if (photoRequired && payload.photoConfirmed !== true) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Centang konfirmasi bahwa foto menunjukkan kedua pemain dengan pemenang kepala raket ke atas dan yang kalah ke bawah.",
      },
      { status: 400 }
    );
  }

  try {
    const result = await submitMatchResult(user.id, {
      matchId: params.id,
      team1Score: payload.team1Score,
      team2Score: payload.team2Score,
      winnerTeam: payload.winnerTeam,
      photoProofPaths,
      photoUrls,
    });
    return NextResponse.json({ success: true, result });
  } catch (err: unknown) {
    const message = safeApiErrorMessage(err, "Hasil gagal dikirim.");
    logError("result.submit", err, { matchId: params.id, userId: user.id });
    return NextResponse.json({ success: false, message }, { status: 400 });
  }
}