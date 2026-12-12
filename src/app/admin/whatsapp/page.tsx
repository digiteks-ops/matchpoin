import { requirePageRole } from "@/lib/auth/guards";
import { hasRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { WhatsappStatusClient } from "./WhatsappStatusClient";

export const dynamic = "force-dynamic";

export default async function AdminWhatsappPage() {
  const session = await requirePageRole("admin", "/admin/whatsapp");
  const roles = await getUserRoles(session.user.id).catch(() => []);
  const isSuperAdmin = hasRole(roles, "super_admin");

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="page-shell space-y-6">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
            Admin
          </p>
          <h1 className="font-heading text-2xl font-extrabold text-slate-900">
            Status WhatsApp
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau gateway GOWA, antrean pesan, dan kirim pesan tes. Kredensial
            hanya ada di server dan tidak pernah ditampilkan di sini.
          </p>
        </div>
        <WhatsappStatusClient canBroadcast={isSuperAdmin} />
      </div>
    </div>
  );
}
