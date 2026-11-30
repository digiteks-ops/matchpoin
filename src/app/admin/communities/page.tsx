import { requirePageRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listCommunitiesForAdmin,
  listPendingCommunityApplications,
  listReviewedCommunityApplications,
  type AdminCommunityRow,
  type HostRequestRow,
} from "@/lib/supabase/community-host-service";
import { CommunityApprovalsClient } from "./CommunityApprovalsClient";

export const dynamic = "force-dynamic";

export default async function AdminCommunitiesPage() {
  await requirePageRole("super_admin", "/admin");

  let pending: HostRequestRow[] = [];
  let history: HostRequestRow[] = [];
  let communities: AdminCommunityRow[] = [];
  let errorMessage: string | null = null;

  try {
    [pending, history, communities] = await Promise.all([
      listPendingCommunityApplications(),
      listReviewedCommunityApplications(20),
      listCommunitiesForAdmin(),
    ]);
  } catch (error) {
    logError("admin.communities", error);
    errorMessage = "Data komunitas belum bisa dimuat. Coba muat ulang halaman.";
  }

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="container mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
            Super Admin
          </p>
          <h1 className="font-heading text-2xl font-extrabold text-slate-900">
            Pendaftaran Komunitas
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Tinjau pendaftaran komunitas baru dari pemain, lalu setujui, tolak, atau hapus
            komunitas yang sudah terdaftar.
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

        <CommunityApprovalsClient
          pending={pending}
          history={history}
          communities={communities}
        />
      </div>
    </div>
  );
}
