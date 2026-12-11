"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, MapPin, Trash2, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatIndonesianDate, formatIndonesianTime } from "@/lib/utils";
import type { HostMatchRow } from "@/lib/services/host-match-list-service";

interface HostMatchListProps {
  matches: HostMatchRow[];
}

function statusVariant(status: string): "default" | "secondary" | "success" | "destructive" | "outline" {
  if (status === "confirmed" || status === "completed") return "success";
  if (status === "pending" || status === "open") return "default";
  if (status === "disputed" || status === "rejected") return "destructive";
  return "secondary";
}

/**
 * Daftar pertandingan buatan host + tombol Hapus.
 *
 * Tombol Hapus hanya muncul untuk match yang boleh dihapus (belum punya hasil
 * dan bukan match turnamen); server menolak sisanya. Setelah berhasil, baris
 * dihapus dari layar dan halaman disegarkan agar total/riwayat ikut akurat.
 */
export function HostMatchList({ matches }: HostMatchListProps) {
  const router = useRouter();
  const [rows, setRows] = useState(matches);
  const [target, setTarget] = useState<HostMatchRow | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const openDialog = (row: HostMatchRow) => {
    setTarget(row);
    setError(null);
  };

  const closeDialog = () => {
    if (busy) return;
    setTarget(null);
    setError(null);
  };

  const confirmDelete = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/host/matches/${target.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: "Dihapus oleh host pembuat pertandingan.",
        }),
      });
      const result = (await response.json().catch(() => null)) as
        | { success?: boolean; message?: string }
        | null;
      if (!response.ok || !result?.success) {
        throw new Error(result?.message || "Pertandingan gagal dihapus. Coba lagi.");
      }
      setRows((current) => current.filter((row) => row.id !== target.id));
      setNotice(`Pertandingan "${target.title}" dihapus.`);
      setTarget(null);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pertandingan gagal dihapus. Coba lagi.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800"
        >
          {notice}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-xs text-slate-500">
          Belum ada pertandingan yang Anda buat.
        </p>
      ) : (
        <ul className="space-y-2">
          {rows.map((match) => (
            <li
              key={match.id}
              className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/matches/${match.id}`}
                      className="truncate font-heading text-sm font-bold text-slate-900 hover:text-matchpoin-navy"
                    >
                      {match.title}
                    </Link>
                    <Badge variant={statusVariant(match.status)} className="text-[10px]">
                      {match.status_label}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500">{match.category_label}</p>

                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    <span>
                      {formatIndonesianDate(match.match_date, {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                      {" · "}
                      {formatIndonesianTime(`1970-01-01T${match.start_time}+08:00`)} WITA
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5 text-slate-400" />
                      {match.participant_count} pemain
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5 text-slate-400" />
                      {match.court_name || "Lapangan belum ditetapkan"}
                      {match.city_name && `, ${match.city_name}`}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Link href={`/matches/${match.id}`}>
                    <Button variant="outline" size="sm" className="text-xs">
                      Detail
                    </Button>
                  </Link>
                  {match.can_delete ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5 border-red-200 text-xs text-red-600 hover:bg-red-50"
                      onClick={() => openDialog(match)}
                      aria-label={`Hapus pertandingan ${match.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Hapus
                    </Button>
                  ) : (
                    <span
                      className="max-w-[10rem] text-right text-[10px] leading-tight text-slate-400"
                      title={
                        match.tournament_id
                          ? "Pertandingan turnamen hanya dapat dihapus Super Admin."
                          : "Pertandingan yang sudah punya hasil tidak dapat dihapus; gunakan pembatalan lewat admin."
                      }
                    >
                      {match.tournament_id
                        ? "Match turnamen"
                        : "Sudah ada hasil"}
                    </span>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {target && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="host-delete-match-title"
            className="relative w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
          >
            <button
              type="button"
              onClick={closeDialog}
              disabled={busy}
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-600 disabled:opacity-50"
              aria-label="Tutup"
            >
              <X className="h-5 w-5" />
            </button>

            <div className="space-y-2">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
                <Trash2 className="h-5 w-5" />
              </div>
              <h3
                id="host-delete-match-title"
                className="font-heading text-lg font-bold text-slate-900"
              >
                Hapus pertandingan?
              </h3>
              <p className="text-sm text-slate-600">
                Pertandingan{" "}
                <span className="font-semibold text-slate-900">{target.title}</span> akan
                dihapus permanen beserta peserta, undangan, dan diskusinya. Tindakan ini
                tidak dapat dibatalkan.
              </p>
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] leading-relaxed text-amber-800">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                Jika pertandingan hanya batal, gunakan tombol Batalkan di halaman detail
                supaya riwayatnya tetap tersimpan.
              </span>
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-700"
              >
                {error}
              </p>
            )}

            <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-end">
              <Button type="button" variant="outline" onClick={closeDialog} disabled={busy}>
                Batal
              </Button>
              <Button
                type="button"
                onClick={confirmDelete}
                disabled={busy}
                className="gap-1.5 bg-red-600 text-white hover:bg-red-700"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                Hapus Permanen
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}