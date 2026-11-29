"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PlayerName } from "@/components/players/player-name";
import { formatIndonesianDate } from "@/lib/utils";
import type {
  PendingHostApplication,
  ReviewedHostApplication,
} from "@/lib/supabase/host-application-service";
import {
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  ShieldCheck,
  XCircle,
} from "lucide-react";

interface HostApprovalsClientProps {
  pending: PendingHostApplication[];
  history: ReviewedHostApplication[];
}

type Decision = "approved" | "rejected";

export function HostApprovalsClient({ pending, history }: HostApprovalsClientProps) {
  const router = useRouter();
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [rejectingUserId, setRejectingUserId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const pendingCount = pending.length;
  const approvedCount = useMemo(
    () => history.filter((row) => row.status === "approved").length,
    [history]
  );
  const rejectedCount = useMemo(
    () => history.filter((row) => row.status === "rejected").length,
    [history]
  );

  async function submitDecision(userId: string, decision: Decision, note?: string) {
    setBusyUserId(userId);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/admin/hosts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, decision, note: note ?? null }),
      });
      const result = (await response.json().catch(() => null)) as
        | { success?: boolean; message?: string }
        | null;
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || "Keputusan gagal disimpan.");
      }
      setNotice(
        decision === "approved"
          ? "Pendaftaran host disetujui. Pemain sudah mendapat notifikasi."
          : "Pendaftaran host ditolak. Pemain sudah mendapat notifikasi."
      );
      setRejectingUserId(null);
      setRejectNote("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Keputusan gagal disimpan.");
    } finally {
      setBusyUserId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">Menunggu Persetujuan</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-extrabold text-slate-900">{pendingCount}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">Disetujui (terakhir)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-extrabold text-emerald-700">{approvedCount}</p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">Ditolak (terakhir)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-extrabold text-rose-700">{rejectedCount}</p>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-5 w-5 text-matchpoin-navy" />
            Pengajuan Host Menunggu Persetujuan
          </CardTitle>
          <CardDescription className="text-xs">
            Pemain yang mendaftar sebagai host belum dapat mengakses area host sampai disetujui.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">Tidak ada pengajuan host yang menunggu.</p>
          ) : (
            <ul className="space-y-3">
              {pending.map((row) => {
                const busy = busyUserId === row.userId;
                const rejecting = rejectingUserId === row.userId;
                return (
                  <li key={row.userId} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-bold text-slate-900">
                          <PlayerName name={row.name} rating={row.rating} />
                        </p>
                        <p className="truncate text-xs text-slate-500">{row.email || "Email belum diisi"}</p>
                        <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <MessageCircle className="h-3.5 w-3.5" />
                            {row.whatsapp || "WhatsApp belum diisi"}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {row.cityName || "Lokasi belum diisi"}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />
                            {formatIndonesianDate(row.requestedAt)}
                          </span>
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button
                          variant="tennis"
                          size="sm"
                          className="text-matchpoin-navy"
                          disabled={busy}
                          onClick={() => submitDecision(row.userId, "approved")}
                        >
                          {busy && !rejecting ? (
                            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="mr-1.5 h-4 w-4" />
                          )}
                          Terima
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-rose-600"
                          disabled={busy}
                          onClick={() => {
                            setError(null);
                            setNotice(null);
                            setRejectingUserId(rejecting ? null : row.userId);
                            setRejectNote("");
                          }}
                        >
                          <XCircle className="mr-1.5 h-4 w-4" />
                          Tolak
                        </Button>
                      </div>
                    </div>

                    {rejecting && (
                      <div className="mt-3 space-y-2 rounded-lg border border-rose-200 bg-rose-50/60 p-3">
                        <label
                          htmlFor={`reject-note-${row.userId}`}
                          className="block text-xs font-semibold text-rose-700"
                        >
                          Alasan penolakan (opsional, dikirim ke pemain)
                        </label>
                        <textarea
                          id={`reject-note-${row.userId}`}
                          value={rejectNote}
                          onChange={(event) => setRejectNote(event.target.value)}
                          rows={2}
                          className="w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-rose-400 focus:outline-none"
                          placeholder="Contoh: data komunitas belum lengkap."
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setRejectingUserId(null);
                              setRejectNote("");
                            }}
                            disabled={busy}
                          >
                            Batal
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="border-rose-300 text-rose-700"
                            disabled={busy}
                            onClick={() => submitDecision(row.userId, "rejected", rejectNote)}
                          >
                            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                            Tolak Pengajuan
                          </Button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="text-base">Riwayat Keputusan</CardTitle>
          <CardDescription className="text-xs">
            {history.length} keputusan terakhir. Pemain menerima notifikasi aplikasi dan WhatsApp
            (bila nomornya tersedia).
          </CardDescription>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">Belum ada keputusan pengajuan host.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-4 font-semibold">Pemain</th>
                    <th className="py-2 pr-4 font-semibold">Status</th>
                    <th className="py-2 pr-4 font-semibold">Catatan</th>
                    <th className="py-2 font-semibold">Diputuskan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((row) => (
                    <tr key={row.userId} className="align-top">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900">
                          <PlayerName name={row.name} rating={row.rating} />
                        </p>
                        <p className="text-xs text-slate-500">{row.email || "-"}</p>
                      </td>
                      <td className="py-3 pr-4">
                        {row.status === "approved" ? (
                          <Badge variant="success" className="gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Disetujui
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="gap-1 text-rose-700">
                            <XCircle className="h-3 w-3" /> Ditolak
                          </Badge>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-600">{row.note || "-"}</td>
                      <td className="py-3 text-xs text-slate-600">
                        {row.reviewedAt ? formatIndonesianDate(row.reviewedAt) : "-"}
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
  );
}
