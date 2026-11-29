import { requirePageRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listPendingHostApplications,
  listReviewedHostApplications,
  type PendingHostApplication,
  type ReviewedHostApplication,
} from "@/lib/supabase/host-application-service";
import { HostApprovalsClient } from "./HostApprovalsClient";

export const dynamic = "force-dynamic";

export default async function AdminHostsPage() {
  await requirePageRole("super_admin", "/admin");

  let pending: PendingHostApplication[] = [];
  let history: ReviewedHostApplication[] = [];
  let errorMessage: string | null = null;
  try {
    [pending, history] = await Promise.all([
      listPendingHostApplications(),
      listReviewedHostApplications(),
    ]);
  } catch (error) {
    logError("admin.hosts", error);
    errorMessage = "Data pengajuan host belum bisa dimuat. Coba muat ulang halaman.";
  }

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="container mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
            Super Admin
          </p>
          <h1 className="font-heading text-2xl font-extrabold text-slate-900">
            Persetujuan Host
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tinjau pengajuan host baru. Setelah disetujui, pemain mendapat role host,
            notifikasi aplikasi, dan akses ke area host.
          </p>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
          >
            {errorMessage}
          </div>
        )}

        <HostApprovalsClient pending={pending} history={history} />
      </div>
    </div>
  );
}