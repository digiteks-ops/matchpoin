import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import {
  PHOTO_PROOF_MAX_BYTES,
  extensionForImageType,
  validatePhotoProof,
} from "@/lib/matches/photo-proof-core.mjs";
import {
  isMatchProofKey,
  removeMatchProofObject,
  signMatchProofUrl,
  uploadMatchProofObject,
} from "@/lib/storage/supabase";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Foto bukti hasil pertandingan (Phase 4 PART 2).
 *
 * Berkas dibaca di server, diverifikasi dari magic bytes (bukan MIME klien),
 * dibatasi 1 MB, lalu metadata EXIF/GPS dibuang sebelum disimpan ke bucket
 * privat `match-proofs`. Hanya peserta pertandingan yang boleh mengunggah.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.id) {
    return NextResponse.json({ success: false, message: "Harus login." }, { status: 401 });
  }

  try {
    const [{ data: participant }, { data: match }] = await Promise.all([
      supabase
        .from("match_participants")
        .select("user_id")
        .eq("match_id", params.id)
        .eq("user_id", user.id)
        .maybeSingle(),
      supabase.from("matches").select("id, organizer_id").eq("id", params.id).maybeSingle(),
    ]);

    if (!match) {
      return NextResponse.json(
        { success: false, message: "Pertandingan tidak ditemukan." },
        { status: 404 }
      );
    }
    if (!participant && match.organizer_id !== user.id) {
      return NextResponse.json(
        { success: false, message: "Hanya peserta pertandingan yang dapat mengunggah foto bukti." },
        { status: 403 }
      );
    }

    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json({ success: false, message: "Berkas foto tidak ditemukan." }, { status: 400 });
    }

    if (file.size > PHOTO_PROOF_MAX_BYTES) {
      return NextResponse.json(
        {
          success: false,
          message: `Ukuran foto maksimal 1 MB. Kompres foto lalu coba lagi.`,
        },
        { status: 400 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validation = validatePhotoProof(bytes);
    if (!validation.ok || !validation.type || !validation.bytes) {
      return NextResponse.json(
        { success: false, message: validation.error ?? "Foto tidak valid." },
        { status: 400 }
      );
    }

    const extension = extensionForImageType(validation.type);
    if (!extension) {
      return NextResponse.json({ success: false, message: "Format foto tidak didukung." }, { status: 400 });
    }

    const path = await uploadMatchProofObject({
      matchId: params.id,
      userId: user.id,
      bytes: validation.bytes,
      contentType: validation.type,
      extension,
    });

    return NextResponse.json({
      success: true,
      path,
      previewUrl: await signMatchProofUrl(path),
    });
  } catch (error) {
    logError("match.proof.upload", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      { success: false, message: "Foto bukti gagal diunggah. Coba lagi." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.id) {
    return NextResponse.json({ success: false, message: "Harus login." }, { status: 401 });
  }

  let payload: { path?: string };
  try {
    payload = (await request.json()) as { path?: string };
  } catch {
    return NextResponse.json({ success: false, message: "Permintaan tidak valid." }, { status: 400 });
  }

  const path = typeof payload.path === "string" ? payload.path : "";
  if (!isMatchProofKey(path, params.id, user.id)) {
    return NextResponse.json({ success: false, message: "Berkas tidak ditemukan." }, { status: 404 });
  }

  await removeMatchProofObject(path);
  return NextResponse.json({ success: true });
}
