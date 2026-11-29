import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requirePageRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listAdminReferralRegistrations,
  type AdminReferralRegistration,
} from "@/lib/supabase/referral-service";
import { formatIndonesianDate } from "@/lib/utils";
import { PlayerName } from "@/components/players/player-name";
import { Link2, Users } from "lucide-react";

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

  const hostKeys = new Set(
    rows.map((row) => row.hostId ?? row.communityId).filter(Boolean)
  );
  const communityKeys = new Set(rows.map((row) => row.communityId));

  return (
    <div className="flex-1 bg-slate-50 py-8">
      <div className="container mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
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

        <div className="grid gap-4 sm:grid-cols-3">
          <Card className="border-slate-200">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-slate-600">
                Total Pendaftar Referral
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-heading text-3xl font-extrabold text-slate-900">
                {rows.length}
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-slate-600">
                Host dengan Referral
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-heading text-3xl font-extrabold text-slate-900">
                {hostKeys.size}
              </p>
            </CardContent>
          </Card>
          <Card className="border-slate-200">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-slate-600">
                Komunitas Terlibat
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="font-heading text-3xl font-extrabold text-slate-900">
                {communityKeys.size}
              </p>
            </CardContent>
          </Card>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800"
          >
            {errorMessage}
          </div>
        )}

        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-5 w-5 text-matchpoin-navy" />
              Data Pendaftaran melalui Referral
            </CardTitle>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <p className="py-6 text-sm text-slate-500">
                Belum ada pemain yang mendaftar melalui tautan referral host.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                      <th className="py-2 pr-4 font-semibold">Pemain</th>
                      <th className="py-2 pr-4 font-semibold">WhatsApp</th>
                      <th className="py-2 pr-4 font-semibold">Host / Komunitas</th>
                      <th className="py-2 pr-4 font-semibold">Kode</th>
                      <th className="py-2 font-semibold">Tanggal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((row) => (
                      <tr key={row.id} className="align-top">
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-900">
                            <PlayerName
                              name={row.playerName || "Pemain"}
                              rating={row.playerRating}
                            />
                          </p>
                          <p className="text-xs text-slate-500">
                            {row.playerEmail || "-"}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-slate-700">
                          {row.playerWhatsapp || (
                            <span className="text-slate-400">Belum diisi</span>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <p className="font-semibold text-slate-900">
                            {row.hostName ? (
                              <PlayerName name={row.hostName} rating={row.hostRating} />
                            ) : (
                              row.hostEmail || "Host tidak diketahui"
                            )}
                          </p>
                          <p className="text-xs text-slate-500">
                            {row.communityName}
                          </p>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge variant="outline" className="gap-1 font-mono">
                            <Link2 className="h-3 w-3" />
                            {row.referralCode}
                          </Badge>
                        </td>
                        <td className="py-3 text-xs text-slate-600">
                          {formatIndonesianDate(row.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}