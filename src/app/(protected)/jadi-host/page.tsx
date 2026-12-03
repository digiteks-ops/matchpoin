import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { HostRequestPanel } from "@/components/community/host-request-panel";
import { requirePageUser } from "@/lib/auth/guards";
import { hasRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import {
  getMyHostRequest,
  listHostableCommunities,
} from "@/lib/supabase/community-host-service";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export default async function JadiHostPage() {
  const session = await requirePageUser("/jadi-host");
  const userId = session.user.id;
  const roles = await getUserRoles(userId);
  const isHost = hasRole(roles, "host");

  const [request, communities] = await Promise.all([
    getMyHostRequest(userId),
    listHostableCommunities(userId).catch((error) => {
      logError("jadi-host.communities", error, { userId });
      return [];
    }),
  ]);

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="page-shell space-y-5 px-4 sm:px-6">
        <Link
          href="/player"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-matchpoin-navy"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke dashboard
        </Link>

        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
            Peran
          </p>
          <h1 className="font-heading text-2xl font-extrabold text-slate-900">
            Ajukan Menjadi Host
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Host dapat mengelola komunitas, menyetujui anggota, dan membuat pertandingan.
            Host juga tetap dapat bermain sebagai pemain.
          </p>
        </div>

        {/* Pengguna yang sudah berperan host tetap boleh mendaftarkan komunitas
            baru (mis. komunitas kedua). Dulu halaman ini menutup formulir dan
            hanya menampilkan "Anda sudah memiliki akses host", sehingga host
            tanpa komunitas tidak bisa membuat komunitas sama sekali. */}
        {isHost && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <p className="font-semibold">Anda sudah memiliki akses host.</p>
            <p className="mt-1 text-xs leading-relaxed text-emerald-700">
              Buka{" "}
              <Link href="/host" className="font-bold underline">
                dasbor host
              </Link>{" "}
              untuk mengelola komunitas Anda. Ingin menambah komunitas lain? Daftarkan lewat
              formulir di bawah.
            </p>
          </div>
        )}

        <HostRequestPanel
          request={request}
          communities={communities}
          initialTab={isHost ? "new" : "join"}
        />
      </div>
    </div>
  );
}
