import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { getCurrentUser } from "@/lib/auth/supabase-session";
import { logError } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  HostRequestError,
  cancelMyHostRequest,
  decideHostRequest,
  requestJoinAsHost,
  requestNewCommunity,
} from "@/lib/supabase/community-host-service";

export const dynamic = "force-dynamic";

interface Payload {
  action?: unknown;
  requestId?: unknown;
  communityId?: unknown;
  message?: unknown;
  communityName?: unknown;
  city?: unknown;
  description?: unknown;
  adminPhone?: unknown;
  approve?: unknown;
  note?: unknown;
}

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const text = value.trim();
  if (text.length > max) return undefined;
  return text || null;
}

function fail(message: string, status = 400) {
  return NextResponse.json({ success: false, message }, { status });
}

/**
 * Pengajuan host dari sisi pemain.
 *   action = "join"     -> ajukan jadi host di komunitas yang sudah ada
 *   action = "new"      -> daftarkan komunitas baru (menunggu Super Admin)
 *   action = "cancel"   -> batalkan pengajuan sendiri yang masih menunggu
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Anda harus masuk terlebih dahulu.", 401);

  // Rate limit (audit Phase 1): cegah spam pengajuan/pembatalan host.
  const limited = await enforceRateLimit(`host-request:${user.id}`, 10, 600);
  if (limited) return limited;

  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return fail("Permintaan tidak valid.");
  }

  try {
    if (payload.action === "join") {
      const communityId =
        typeof payload.communityId === "string" ? payload.communityId.trim() : "";
      if (!communityId) return fail("Pilih komunitas terlebih dahulu.");
      const message = optionalText(payload.message, 500);
      if (message === undefined) return fail("Pesan pengajuan terlalu panjang.");

      await requestJoinAsHost({ userId: user.id, communityId, message });
      return NextResponse.json({ success: true, status: "pending" });
    }

    if (payload.action === "new") {
      const communityName =
        typeof payload.communityName === "string" ? payload.communityName.trim() : "";
      if (communityName.length < 2 || communityName.length > 80) {
        return fail("Nama komunitas wajib diisi (2-80 karakter).");
      }
      const city = optionalText(payload.city, 80);
      const description = optionalText(payload.description, 1000);
      const adminPhone = optionalText(payload.adminPhone, 32);
      const message = optionalText(payload.message, 500);
      if (
        city === undefined ||
        description === undefined ||
        adminPhone === undefined ||
        message === undefined
      ) {
        return fail("Data komunitas tidak valid.");
      }

      await requestNewCommunity({
        userId: user.id,
        communityName,
        city,
        description,
        adminPhone,
        message,
      });
      return NextResponse.json({ success: true, status: "pending" });
    }

    if (payload.action === "cancel") {
      const requestId =
        typeof payload.requestId === "string" ? payload.requestId.trim() : "";
      if (!requestId) return fail("Pengajuan host tidak ditemukan.");
      await cancelMyHostRequest(user.id, requestId);
      return NextResponse.json({ success: true });
    }

    return fail("Aksi pengajuan host tidak dikenal.");
  } catch (error) {
    logError("host-request.api", error, { action: payload.action, userId: user.id });
    return fail(
      error instanceof HostRequestError
        ? error.message
        : "Pengajuan gagal diproses. Coba lagi."
    );
  }
}

/**
 * Keputusan pengajuan host.
 *   - host utama memutuskan pengajuan "join" untuk komunitasnya
 *   - Super Admin memutuskan pendaftaran komunitas baru ("new")
 * Aturan yang sama ditegakkan lagi di RPC decide_community_host_request.
 */
export async function PATCH(request: Request) {
  const guard = await requireApiRole("host");
  if (guard instanceof NextResponse) return guard;

  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return fail("Permintaan tidak valid.");
  }

  const requestId =
    typeof payload.requestId === "string" ? payload.requestId.trim() : "";
  if (!requestId) return fail("Pengajuan host tidak ditemukan.");
  if (typeof payload.approve !== "boolean") {
    return fail("Keputusan pengajuan host tidak valid.");
  }
  const note = optionalText(payload.note, 500);
  if (note === undefined) return fail("Catatan terlalu panjang.");

  try {
    await decideHostRequest({
      requestId,
      actorId: guard.session.user.id,
      approve: payload.approve,
      note,
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("host-request.decide", error, {
      requestId,
      actorId: guard.session.user.id,
    });
    return fail(
      error instanceof HostRequestError
        ? error.message
        : "Keputusan pengajuan host gagal disimpan."
    );
  }
}
