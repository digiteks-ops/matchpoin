"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PlayerName } from "@/components/players/player-name";
import { formatIndonesianDate } from "@/lib/utils";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import type {
  AdminCommunityRow,
  HostRequestRow,
} from "@/lib/supabase/community-host-service";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageCircle,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";

interface CommunityApprovalsClientProps {
  pending: HostRequestRow[];
  history: HostRequestRow[];
  communities: AdminCommunityRow[];
}

/**
 * Halaman Super Admin untuk pendaftaran komunitas:
 *   - menyetujui / menolak pendaftaran komunitas baru (PATCH /api/host-requests)
 *   - menghapus komunitas terdaftar (DELETE /api/admin/communities/[id])
 */
export function CommunityApprovalsClient({
  pending,
  history,
  communities,
}: CommunityApprovalsClientProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const approvedCount = useMemo(
    () => history.filter((row) => row.status === "approved").length,
    [history]
  );
  const rejectedCount = useMemo(
    () => history.filter((row) => row.status === "rejected").length,
    [history]
  );

  function resetMessages() {
    setError(null);
    setNotice(null);
  }

  async function decide(requestId: string, approve: boolean, decisionNote?: string) {
    setBusyId(requestId);
    resetMessages();
    if (isOffline()) {
      setError(ERROR_NETWORK);
      setBusyId(null);
      return;
    }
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
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice(
        approve
          ? "Pendaftaran komunitas disetujui. Pemain kini menjadi host utama."
          : "Pendaftaran komunitas ditolak. Pemain sudah menerima notifikasi."
      );
      setRejectingId(null);
      setNote("");
      router.refresh();
    } catch (err) {
      logError("admin.communities.decide", err, { requestId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setBusyId(null);
    }
  }

  async function removeCommunity(communityId: string) {
    setBusyId(communityId);
    resetMessages();
    if (isOffline()) {
      setError(ERROR_NETWORK);
      setBusyId(null);
      return;
    }
    try {
      const response = await fetch(`/api/admin/communities/${communityId}`, {
        method: "DELETE",
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice("Komunitas dihapus.");
      setConfirmDeleteId(null);
      router.refresh();
    } catch (err) {
      logError("admin.communities.delete", err, { communityId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">
              Menunggu Persetujuan
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-extrabold text-slate-900">
              {pending.length}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">
              Disetujui (terakhir)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-extrabold text-emerald-700">
              {approvedCount}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">
              Ditolak (terakhir)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-extrabold text-rose-700">
              {rejectedCount}
            </p>
          </CardContent>
        </Card>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-5 w-5 text-matchpoin-navy" />
            Pendaftaran Komunitas Baru
          </CardTitle>
          <CardDescription className="text-xs">
            Setelah disetujui, komunitas dibuat dan pemohon menjadi host utama komunitas
            tersebut.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">
              Tidak ada pendaftaran komunitas yang menunggu.
            </p>
          ) : (
            <ul className="space-y-3">
              {pending.map((row) => {
                const busy = busyId === row.id;
                const rejecting = rejectingId === row.id;
                return (
                  <li key={row.id} className="rounded-xl border border-slate-200 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <p className="font-heading text-sm font-bold text-slate-900">
                          {row.communityName}
                        </p>
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {row.city || "Kota belum diisi"}
                          </span>
                          {row.adminPhone && (
                            <span className="inline-flex items-center gap-1">
                              <MessageCircle className="h-3.5 w-3.5" />
                              {row.adminPhone}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3.5 w-3.5" />
                            {formatIndonesianDate(row.createdAt, {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}
                          </span>
                        </p>
                        <p className="text-xs text-slate-600">
                          Pemohon:{" "}
                          <span className="font-semibold text-slate-800">
                            <PlayerName
                              name={row.applicantName}
                              rating={row.applicantRating}
                            />
                          </span>
                          {row.applicantEmail ? ` · ${row.applicantEmail}` : ""}
                        </p>
                        {row.description && (
                          <p className="rounded-lg bg-slate-50 p-2 text-[11px] leading-relaxed text-slate-600">
                            {row.description}
                          </p>
                        )}
                        {row.message && (
                          <p className="rounded-lg bg-amber-50 p-2 text-[11px] leading-relaxed text-amber-800">
                            Catatan pemohon: {row.message}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <Button
                          size="sm"
                          variant="tennis"
                          disabled={busy}
                          onClick={() => void decide(row.id, true)}
                          className="gap-1.5 text-xs font-bold text-matchpoin-navy"
                        >
                          {busy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          Setujui
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          className="gap-1.5 text-xs text-rose-600"
                          onClick={() => {
                            resetMessages();
                            setRejectingId(rejecting ? null : row.id);
                            setNote("");
                          }}
                        >
                          <XCircle className="h-4 w-4" />
                          Tolak
                        </Button>
                      </div>
                    </div>

                    {rejecting && (
                      <div className="mt-3 space-y-2 rounded-lg border border-rose-200 bg-rose-50/60 p-3">
                        <label
                          htmlFor={`community-reject-note-${row.id}`}
                          className="block text-xs font-semibold text-rose-700"
                        >
                          Alasan penolakan (opsional, dikirim ke pemohon)
                        </label>
                        <textarea
                          id={`community-reject-note-${row.id}`}
                          value={note}
                          onChange={(event) => setNote(event.target.value)}
                          rows={2}
                          maxLength={500}
                          className="w-full rounded-lg border border-rose-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-rose-400 focus:outline-none"
                          placeholder="Contoh: komunitas serupa sudah terdaftar di kota ini."
                        />
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setRejectingId(null);
                              setNote("");
                            }}
                          >
                            Batal
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="border-rose-300 text-rose-700"
                            disabled={busy}
                            onClick={() => void decide(row.id, false, note)}
                          >
                            {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                            Tolak Pendaftaran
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
          <CardTitle className="text-base">Komunitas Terdaftar</CardTitle>
          <CardDescription className="text-xs">
            {communities.length} komunitas. Menghapus komunitas juga menghapus host dan
            keanggotaannya.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {communities.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">Belum ada komunitas terdaftar.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {communities.map((row) => {
                const busy = busyId === row.id;
                const confirming = confirmDeleteId === row.id;
                return (
                  <li key={row.id} className="py-3">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">{row.name}</p>
                        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3 w-3" />
                            {row.city || "Kota belum diisi"}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Users className="h-3 w-3" />
                            {row.memberCount} anggota
                          </span>
                          <span>
                            {row.hostCount} host · utama: {row.mainHostName || "belum ada"}
                          </span>
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {confirming ? (
                          <>
                            <span className="text-[11px] font-semibold text-rose-700">
                              Hapus permanen?
                            </span>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[11px]"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Batal
                            </Button>
                            <Button
                              size="sm"
                              className="h-7 bg-rose-600 text-[11px] text-white hover:bg-rose-700"
                              disabled={busy}
                              onClick={() => void removeCommunity(row.id)}
                            >
                              {busy && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                              Hapus
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-[11px] text-rose-600"
                            disabled={busy}
                            onClick={() => {
                              resetMessages();
                              setConfirmDeleteId(row.id);
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Hapus
                          </Button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card className="border-slate-200">
        <CardHeader>
          <CardTitle className="text-base">Riwayat Pendaftaran</CardTitle>
          <CardDescription className="text-xs">
            {history.length} keputusan terakhir untuk pendaftaran komunitas baru.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {history.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">Belum ada keputusan pendaftaran.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2 pr-4 font-semibold">Komunitas</th>
                    <th className="py-2 pr-4 font-semibold">Pemohon</th>
                    <th className="py-2 pr-4 font-semibold">Status</th>
                    <th className="py-2 pr-4 font-semibold">Catatan</th>
                    <th className="py-2 font-semibold">Diputuskan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {history.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900">{row.communityName}</p>
                        <p className="text-xs text-slate-500">{row.city || "-"}</p>
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-slate-900">
                          <PlayerName
                            name={row.applicantName}
                            rating={row.applicantRating}
                          />
                        </p>
                        <p className="text-xs text-slate-500">
                          {row.applicantEmail || "-"}
                        </p>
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
                        {row.decidedAt ? formatIndonesianDate(row.decidedAt) : "-"}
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
