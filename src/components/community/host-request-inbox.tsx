"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PlayerName } from "@/components/players/player-name";
import { formatIndonesianDate } from "@/lib/utils";
import type { HostRequestRow } from "@/lib/supabase/community-host-service";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldPlus,
  UserCheck,
  UserX,
} from "lucide-react";

interface HostRequestInboxProps {
  requests: HostRequestRow[];
}

/**
 * Kotak masuk pengajuan host untuk host utama komunitas. Keputusan dikirim ke
 * /api/host-requests dan ditegakkan lagi di server (hanya host utama atau
 * Super Admin yang boleh memutuskan).
 */
export function HostRequestInbox({ requests }: HostRequestInboxProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function decide(requestId: string, approve: boolean, decisionNote?: string) {
    setBusyId(requestId);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/host-requests", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, approve, note: decisionNote ?? null }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || json.success === false) {
        setError(json.message || "Keputusan gagal disimpan.");
        return;
      }
      setNotice(
        approve
          ? "Pengajuan disetujui. Pemain kini menjadi host di komunitas Anda."
          : "Pengajuan ditolak. Pemain sudah menerima notifikasi."
      );
      setRejectingId(null);
      setNote("");
      router.refresh();
    } catch {
      setError("Keputusan gagal disimpan. Periksa koneksi lalu coba lagi.");
    } finally {
      setBusyId(null);
    }
  }

  if (requests.length === 0) {
    return (
      <p className="text-xs text-slate-500">
        Belum ada pengajuan host baru untuk komunitas Anda.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {error && (
        <p className="flex items-start gap-1.5 text-xs text-rose-600">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
      {notice && (
        <p className="flex items-start gap-1.5 text-xs text-emerald-600">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {notice}
        </p>
      )}

      <ul className="space-y-2">
        {requests.map((request) => {
          const busy = busyId === request.id;
          const rejecting = rejectingId === request.id;
          return (
            <li
              key={request.id}
              className="rounded-xl border border-amber-100 bg-amber-50/40 p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-bold text-slate-800">
                    <PlayerName name={request.applicantName} rating={request.applicantRating} />
                  </p>
                  <p className="flex items-center gap-1 text-[10px] text-slate-500">
                    <Clock className="h-3 w-3" />
                    {formatIndonesianDate(request.createdAt, {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </p>
                  <Badge variant="outline" className="text-[10px]">
                    <ShieldPlus className="mr-1 h-3 w-3" />
                    {request.communityName}
                  </Badge>
                  {request.message && (
                    <p className="mt-1 rounded-lg bg-white/70 p-2 text-[11px] leading-relaxed text-slate-600">
                      {request.message}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="tennis"
                    disabled={busy}
                    onClick={() => void decide(request.id, true)}
                    className="gap-1 text-[11px] font-bold text-matchpoin-navy"
                  >
                    {busy ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <UserCheck className="h-3.5 w-3.5" />
                    )}
                    Terima
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setRejectingId(rejecting ? null : request.id);
                      setNote("");
                    }}
                    className="gap-1 text-[11px] text-rose-600 hover:bg-rose-50"
                  >
                    <UserX className="h-3.5 w-3.5" />
                    Tolak
                  </Button>
                </div>
              </div>

              {rejecting && (
                <div className="mt-2 space-y-2 rounded-lg border border-rose-200 bg-white p-2.5">
                  <label
                    htmlFor={`host-request-note-${request.id}`}
                    className="block text-[11px] font-semibold text-rose-700"
                  >
                    Alasan penolakan (opsional, dikirim ke pemain)
                  </label>
                  <textarea
                    id={`host-request-note-${request.id}`}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    rows={2}
                    maxLength={500}
                    className="w-full rounded-md border border-rose-200 px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-rose-200"
                    placeholder="Contoh: host baru perlu aktif dulu sebagai anggota."
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-[11px]"
                      onClick={() => setRejectingId(null)}
                      disabled={busy}
                    >
                      Batal
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 border-rose-300 text-[11px] text-rose-700"
                      disabled={busy}
                      onClick={() => void decide(request.id, false, note)}
                    >
                      {busy && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                      Tolak Pengajuan
                    </Button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
