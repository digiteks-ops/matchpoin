import "server-only";
import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { createAdminClient } from "@/lib/supabase/admin";
import { deleteUserStorageAssets } from "@/lib/storage/user-asset-cleanup";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Hard-deletes a user (super admin only). The RPC performs the FK-safe deletion
 * in one transaction; this route adds storage cleanup and MPR recalculation.
 */
export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requireApiRole("super_admin");
  if (guard instanceof NextResponse) return guard;

  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ success: false, message: "ID pengguna tidak valid." }, { status: 400 });
  }
  if (id === guard.session.user.id) {
    return NextResponse.json(
      { success: false, message: "Tidak dapat menghapus akun sendiri." },
      { status: 400 }
    );
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { success: false, message: "Konfigurasi server admin belum lengkap." },
      { status: 500 }
    );
  }

  const { data: userRow, error: userError } = await admin
    .from("users")
    .select("id, email")
    .eq("id", id)
    .maybeSingle();
  if (userError) {
    logError("admin.users.delete.lookup", userError, { userId: id });
    return NextResponse.json(
      { success: false, message: "Gagal memuat pengguna." },
      { status: 500 }
    );
  }
  if (!userRow) {
    return NextResponse.json({ success: false, message: "Pengguna tidak ditemukan." }, { status: 404 });
  }

  // Collect the user's organized matches before the rows disappear.
  const { data: matchRows, error: matchError } = await admin
    .from("matches")
    .select("id")
    .eq("organizer_id", id);
  if (matchError) {
    logError("admin.users.delete.matches", matchError, { userId: id });
  }
  const matchIds = (matchRows ?? []).map((row: { id: string }) => row.id);

  const { data: counts, error: rpcError } = await admin.rpc("admin_delete_user", {
    p_user_id: id,
    p_actor: guard.session.user.id,
  });
  if (rpcError) {
    // The RPC raises policy errors in Indonesian; pass those through, hide
    // anything unexpected.
    const message = rpcError.message || "";
    const policyMessage = /^(Tidak dapat|Pengguna tidak|Akun Super Admin|Pengguna masih|Hanya Super Admin|Aktor)/.test(
      message
    )
      ? message
      : "Gagal menghapus pengguna. Coba lagi.";
    if (policyMessage.startsWith("Gagal")) {
      logError("admin.users.delete.rpc", rpcError, { userId: id });
    }
    return NextResponse.json({ success: false, message: policyMessage }, { status: 400 });
  }

  let storage = { deleted: 0, failed: 0 };
  try {
    storage = await deleteUserStorageAssets(admin, id, matchIds);
    if (storage.failed > 0) {
      logError("admin.users.delete.storage", new Error("Sebagian objek storage gagal dihapus."), {
        userId: id,
        ...storage,
      });
    }
  } catch (error) {
    logError("admin.users.delete.storage", error, { userId: id });
  }

  let recalculated = true;
  try {
    const { error: recalcError } = await admin.rpc("mpr_recalculate_all_players");
    if (recalcError) throw recalcError;
  } catch (error) {
    recalculated = false;
    logError("admin.users.delete.recalc", error, { userId: id });
  }

  return NextResponse.json({
    success: true,
    user: { id: userRow.id, email: userRow.email },
    counts: counts ?? {},
    storage,
    recalculated,
  });
}