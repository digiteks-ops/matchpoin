import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { hasRole } from "@/lib/auth/roles";
import { logError } from "@/lib/errors";
import { processOutbox } from "@/lib/notifications/whatsapp-outbox";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
// Batch kecil (<=5) dengan jeda 3–8 detik; 60 detik cukup untuk satu putaran.
export const maxDuration = 60;

/**
 * Memproses sebagian antrean WhatsApp. Dipanggil berulang oleh UI pembuat
 * pertandingan/admin sampai antrean kosong. Hanya pemain yang pernah membuat
 * pertandingan (atau host/admin) yang boleh memicu.
 */
export async function POST() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Anda harus masuk terlebih dahulu." },
      { status: 401 }
    );
  }

  let allowed = false;
  try {
    const roles = await getUserRoles(user.id);
    allowed = hasRole(roles, "admin") || hasRole(roles, "host");
  } catch {
    allowed = false;
  }
  if (!allowed) {
    const { count } = await supabase
      .from("matches")
      .select("id", { count: "exact", head: true })
      .eq("organizer_id", user.id);
    allowed = (count ?? 0) > 0;
  }
  if (!allowed) {
    return NextResponse.json(
      { success: false, message: "Anda tidak memiliki akses untuk tindakan ini." },
      { status: 403 }
    );
  }

  try {
    const result = await processOutbox();
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("whatsapp.process", error, { userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal memproses antrean WhatsApp." },
      { status: 500 }
    );
  }
}
