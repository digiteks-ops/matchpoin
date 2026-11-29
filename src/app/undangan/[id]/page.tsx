import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getInvitationForUser } from "@/lib/services/match-invite-service";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calendar, Clock, MapPin, User } from "lucide-react";
import { formatIndonesianDate, formatIndonesianTime } from "@/lib/utils";
import { InvitationResponse } from "./InvitationResponse";

export const dynamic = "force-dynamic";

const STATUS_LABEL: Record<string, string> = {
  queued: "Menunggu dikirim",
  sent: "Menunggu jawaban Anda",
  failed: "Undangan gagal terkirim",
  accepted: "Diterima",
  declined: "Ditolak",
  expired: "Kedaluwarsa",
};

export default async function InvitationPage({
  params,
}: {
  params: { id: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect(`/login?redirectTo=${encodeURIComponent(`/undangan/${params.id}`)}`);
  }

  const invitation = await getInvitationForUser(params.id, user.id);
  if (!invitation) {
    return (
      <div className="flex-1 bg-slate-50 py-12">
        <div className="container mx-auto max-w-xl px-4 sm:px-6">
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="text-base">Undangan tidak ditemukan</CardTitle>
              <CardDescription className="text-xs">
                Tautan undangan ini tidak berlaku untuk akun Anda.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Link href="/dashboard" className="text-sm font-semibold text-matchpoin-navy hover:underline">
                Kembali ke dasbor
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const canRespond = invitation.status === "sent" || invitation.status === "queued";

  return (
    <div className="flex-1 bg-slate-50 py-10">
      <div className="container mx-auto max-w-xl space-y-4 px-4 sm:px-6">
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-matchpoin-tennis">
                  Undangan Bermain
                </p>
                <CardTitle className="mt-1 text-lg">{invitation.matchTitle}</CardTitle>
                <CardDescription className="mt-1 flex items-center gap-1 text-xs">
                  <User className="h-3.5 w-3.5" /> Diundang oleh {invitation.inviterName}
                </CardDescription>
              </div>
              <Badge variant={canRespond ? "tennis" : "secondary"} className="shrink-0 text-[10px]">
                {STATUS_LABEL[invitation.status] ?? invitation.status}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              <p className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                {formatIndonesianDate(invitation.matchDate)}
              </p>
              <p className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {formatIndonesianTime(invitation.startTime)}
              </p>
              <p className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                {invitation.courtName || "Lapangan belum ditentukan"}
              </p>
            </div>

            {canRespond ? (
              <InvitationResponse invitationId={invitation.id} matchId={invitation.matchId} />
            ) : (
              <div className="space-y-2 text-sm text-slate-600">
                <p>
                  {invitation.status === "accepted"
                    ? "Anda sudah menerima undangan ini."
                    : invitation.status === "declined"
                    ? "Anda sudah menolak undangan ini."
                    : "Undangan ini sudah tidak aktif."}
                </p>
                <Link
                  href={`/matches/${invitation.matchId}`}
                  className="text-xs font-semibold text-matchpoin-navy hover:underline"
                >
                  Lihat pertandingan
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        <p className="text-center text-[11px] text-slate-500">
          Balas BERHENTI di WhatsApp untuk tidak menerima undangan lagi. Anda juga dapat
          mengubahnya di halaman profil.
        </p>
      </div>
    </div>
  );
}
