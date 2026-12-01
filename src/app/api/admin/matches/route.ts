import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import { listAdminMatches } from "@/lib/supabase/admin-service";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/matches?q=&page=
 *
 * Daftar pertandingan untuk /admin/settings?tab=matches. Selalu 20 baris per
 * halaman; `q` mencari judul pertandingan, nama pemain peserta, dan nama host.
 */
export async function GET(request: Request) {
  const auth = await requireApiRole("admin");
  if (auth instanceof NextResponse) return auth;

  const url = new URL(request.url);
  const query = url.searchParams.get("q") ?? "";
  const page = Number(url.searchParams.get("page") ?? "1");

  try {
    const result = await listAdminMatches({
      query,
      page: Number.isFinite(page) ? page : 1,
    });
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("admin.matches.list", error, { query });
    return NextResponse.json(
      { success: false, message: "Gagal memuat daftar pertandingan." },
      { status: 500 }
    );
  }
}
