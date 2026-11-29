import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Clock, ShieldCheck, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/guards";
import { hasRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { getHostApplication } from "@/lib/supabase/host-application-service";

export const dynamic = "force-dynamic";

export default async function HostPendingPage() {
  const session = await requirePageUser("/host/pending");
  const roles = await getUserRoles(session.user.id);

  if (hasRole(roles, "host")) redirect("/host");

  const application = await getHostApplication(session.user.id);
  if (!application) redirect("/dashboard?hostStatus=none");

  const pending = application.status === "pending";

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="container mx-auto max-w-xl space-y-6 px-4 sm:px-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-matchpoin-navy"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke dashboard
        </Link>

        <Card className="border-slate-200">
          <CardHeader className="space-y-2">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-matchpoin-navy/5 text-matchpoin-navy">
              {pending ? <Clock className="h-6 w-6" /> : <XCircle className="h-6 w-6 text-rose-600" />}
            </div>
            <CardTitle className="text-xl font-extrabold text-slate-900">
              {pending ? "Pendaftaran Host Menunggu Persetujuan" : "Pendaftaran Host Ditolak"}
            </CardTitle>
            <CardDescription className="text-sm leading-relaxed text-slate-600">
              {pending
                ? "Pengajuan host Anda sedang ditinjau Super Admin. Sementara menunggu, Anda tetap dapat memakai semua fitur pemain: mengikuti pertandingan, liga, turnamen, chat, dan leaderboard."
                : "Pengajuan host Anda belum disetujui. Anda tetap dapat memakai fitur pemain seperti biasa."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {application.note && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                <p className="font-semibold text-slate-700">Catatan admin</p>
                <p className="mt-1 whitespace-pre-line">{application.note}</p>
              </div>
            )}

            <div className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-matchpoin-navy" />
              <p>
                Keputusan akan dikirim lewat notifikasi aplikasi dan WhatsApp. Anda juga dapat
                memeriksa status terbaru di halaman ini.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <Link href="/dashboard">
                <Button variant="tennis" className="text-matchpoin-navy">
                  Ke Dashboard Pemain
                </Button>
              </Link>
              <Link href="/notifications">
                <Button variant="outline">Lihat Notifikasi</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
