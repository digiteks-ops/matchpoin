import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { clearMatchGroupPhoto, setMatchGroupPhoto } from "@/lib/services/match-service";
import { logError } from "@/lib/errors";
import {
  GROUP_PHOTO_MAX_BYTES,
  validateGroupPhoto,
} from "@/lib/matches/group-photo-core.mjs";
import { extensionForImageType } from "@/lib/matches/photo-proof-core.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Foto bersama pertandingan (OPSIONAL, satu foto per pertandingan).
 *
 * Berkas dibaca di server dan diverifikasi dari magic bytes, bukan MIME klien;
 * metadata EXIF/GPS dibuang sebelum disimpan ke bucket publik `match-results`.
 * Hanya penyelenggara dan peserta yang boleh mengunggah atau menghapus.
 * Mengunggah foto baru menggantikan foto sebelumnya.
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
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    if (!file || typeof file === "string") {
      return NextResponse.json(
        { success: false, message: "Berkas foto tidak ditemukan." },
        { status: 400 }
      );
    }

    if (file.size > GROUP_PHOTO_MAX_BYTES) {
      return NextResponse.json(
        {
          success: false,
          message: `Ukuran foto bersama maksimal ${Math.floor(GROUP_PHOTO_MAX_BYTES / 1024 / 1024)} MB. Kompres foto lalu coba lagi.`,
        },
        { status: 400 }
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const validation = validateGroupPhoto(bytes);
    if (!validation.ok || !validation.type || !validation.bytes) {
      return NextResponse.json(
        { success: false, message: validation.error ?? "Foto tidak valid." },
        { status: 400 }
      );
    }

    const extension = extensionForImageType(validation.type);
    if (!extension) {
      return NextResponse.json(
        { success: false, message: "Format foto tidak didukung." },
        { status: 400 }
      );
    }

    const saved = await setMatchGroupPhoto(params.id, user.id, {
      bytes: validation.bytes,
      contentType: validation.type,
      extension,
    });

    return NextResponse.json({ success: true, path: saved.path, url: saved.url });
  } catch (error) {
    logError("match.group_photo.upload", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Foto bersama gagal diunggah. Coba lagi.",
      },
      { status: 400 }
    );
  }
}

export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.id) {
    return NextResponse.json({ success: false, message: "Harus login." }, { status: 401 });
  }

  try {
    await clearMatchGroupPhoto(params.id, user.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("match.group_photo.delete", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error ? error.message : "Foto bersama gagal dihapus. Coba lagi.",
      },
      { status: 400 }
    );
  }
}