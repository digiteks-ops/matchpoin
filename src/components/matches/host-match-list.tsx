"use client";

import Link from "next/link";
import { MapPin, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatIndonesianDate, formatIndonesianTime } from "@/lib/utils";
import type { HostMatchRow } from "@/lib/services/host-match-list-service";

interface HostMatchListProps {
  matches: HostMatchRow[];
  emptyText?: string;
}

function statusVariant(status: string): "default" | "secondary" | "success" | "destructive" | "outline" {
  if (status === "confirmed" || status === "completed") return "success";
  if (status === "pending" || status === "open") return "default";
  if (status === "disputed" || status === "rejected") return "destructive";
  return "secondary";
}

/**
 * Daftar pertandingan buatan host di dasbor host.
 *
 * Penghapusan permanen bukan lagi aksi host di sini. Pembatalan dilakukan dari
 * kartu Aksi di detail laga, sedangkan penghapusan data khusus tetap milik
 * Super Admin.
 */
export function HostMatchList({ matches, emptyText }: HostMatchListProps) {
  if (matches.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-xs text-slate-500">
        {emptyText ?? "Belum ada pertandingan yang Anda buat."}
      </p>
    );
  }

  return (
    <ul className="space-y-2">
      {matches.map((match) => (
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
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}