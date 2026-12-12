import { requirePageRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listAdminReferralRegistrations,
  type AdminReferralRegistration,
} from "@/lib/supabase/referral-service";
import AdminReferralClient from "./AdminReferralClient";

export const dynamic = "force-dynamic";

export default async function AdminReferralPage() {
  await requirePageRole("super_admin", "/admin");

  let rows: AdminReferralRegistration[] = [];
  let errorMessage: string | null = null;
  try {
    rows = await listAdminReferralRegistrations();
  } catch (error) {
    logError("admin.referral", error);
    errorMessage = "Data referral belum bisa dimuat. Coba muat ulang halaman.";
  }

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="page-shell space-y-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
            Super Admin
          </p>
          <h1 className="font-heading text-2xl font-extrabold text-slate-900">
            Referral Host
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Daftar pemain yang mendaftar melalui tautan referral host, beserta
            host dan komunitas asal pendaftarannya.
          </p>
        </div>

        <AdminReferralClient rows={rows} errorMessage={errorMessage} />
      </div>
    </div>
  );
}
