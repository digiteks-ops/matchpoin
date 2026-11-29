import { requirePageRole } from "@/lib/auth/guards";
import { WhatsappStatusClient } from "./WhatsappStatusClient";

export const dynamic = "force-dynamic";

export default async function AdminWhatsappPage() {
  await requirePageRole("admin", "/admin/whatsapp");

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="container mx-auto max-w-5xl space-y-6 px-4 sm:px-6">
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
        <WhatsappStatusClient />
      </div>
    </div>
  );
}
