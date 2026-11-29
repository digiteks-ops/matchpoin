import { requirePageRole } from "@/lib/auth/guards";
import { getAdminReviewQueue, type AdminReviewQueue } from "@/lib/services/admin-review-service";
import { logError } from "@/lib/errors";
import { ShieldAlert } from "lucide-react";
import AdminReviewClient from "./AdminReviewClient";

export const dynamic = "force-dynamic";

const EMPTY_QUEUE: AdminReviewQueue = {
  disputed: [],
  confirmed: [],
  repeatedPairs: [],
  ratingJumps: [],
};

export default async function AdminReviewPage() {
  await requirePageRole("admin", "/admin/sengketa");

  let queue = EMPTY_QUEUE;
  let loadError: string | null = null;

  try {
    queue = await getAdminReviewQueue();
  } catch (error) {
    logError("admin.review", error);
    const message = error instanceof Error ? error.message : "";
    loadError = /service role is not configured/i.test(message)
      ? "Konfigurasi server admin belum lengkap. Pastikan SUPABASE_SERVICE_ROLE_KEY sudah diset."
      : "Gagal memuat antrean peninjauan. Coba muat ulang halaman ini.";
  }

  return (
    <div className="space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-4">
        <h1 className="flex items-center gap-2 font-heading text-xl font-extrabold text-slate-900">
          <ShieldAlert className="h-5 w-5 text-matchpoin-tennis" />
          Peninjauan Hasil &amp; Sanggahan
        </h1>
        <p className="max-w-2xl text-xs leading-relaxed text-slate-500">
          Admin dapat mengonfirmasi hasil, mengganti pemenang, atau membatalkan (void)
          pertandingan beserta pembalikan rating MPR-nya. Setiap keputusan dicatat di audit log.
        </p>
      </div>

      {loadError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
          {loadError}
        </div>
      )}

      {!loadError && <AdminReviewClient queue={queue} />}
    </div>
  );
}
