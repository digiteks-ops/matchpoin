"use client";

import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PlayerName } from "@/components/players/player-name";
import { formatIndonesianDate } from "@/lib/utils";
import type { AdminReferralRegistration } from "@/lib/supabase/referral-service";
import { Link2, Users } from "lucide-react";

interface AdminReferralClientProps {
  rows: AdminReferralRegistration[];
  errorMessage?: string | null;
}

export default function AdminReferralClient({
  rows,
  errorMessage = null,
}: AdminReferralClientProps) {
  const [selectedFilter, setSelectedFilter] = useState<string>("all");

  const { communityOptions, hostOptions } = useMemo(() => {
    const communities = new Map<string, string>();
    const hosts = new Map<string, string>();

    for (const row of rows) {
      if (row.communityId && !communities.has(row.communityId)) {
        communities.set(row.communityId, row.communityName || "Komunitas");
      }
      if (row.hostId && !hosts.has(row.hostId)) {
        hosts.set(row.hostId, row.hostName || row.hostEmail || "Host");
      }
    }

    return {
      communityOptions: Array.from(communities.entries())
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label, "id")),
      hostOptions: Array.from(hosts.entries())
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label, "id")),
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (selectedFilter === "all") return rows;
    if (selectedFilter.startsWith("community:")) {
      const communityId = selectedFilter.slice("community:".length);
      return rows.filter((row) => row.communityId === communityId);
    }
    if (selectedFilter.startsWith("host:")) {
      const hostId = selectedFilter.slice("host:".length);
      return rows.filter((row) => row.hostId === hostId);
    }
    return rows;
  }, [rows, selectedFilter]);

  const hostKeys = new Set(
    filteredRows.map((row) => row.hostId ?? row.communityId).filter(Boolean)
  );
  const communityKeys = new Set(filteredRows.map((row) => row.communityId));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="border-slate-200">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-slate-600">
              Total Pendaftar Referral
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="font-heading text-3xl font-extrabold text-slate-900">
              {filteredRows.length}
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
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-5 w-5 text-matchpoin-navy" />
              Data Pendaftaran melalui Referral
            </CardTitle>
            <div className="w-full sm:w-72">
              <label htmlFor="referral-filter" className="sr-only">
                Filter Host / Klub / Komunitas
              </label>
              <select
                id="referral-filter"
                value={selectedFilter}
                onChange={(event) => setSelectedFilter(event.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-matchpoin-navy focus:outline-none"
              >
                <option value="all">Semua Host / Klub / Komunitas</option>
                {communityOptions.length > 0 && (
                  <optgroup label="Klub / Komunitas">
                    {communityOptions.map((option) => (
                      <option key={`c-${option.id}`} value={`community:${option.id}`}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                )}
                {hostOptions.length > 0 && (
                  <optgroup label="Host">
                    {hostOptions.map((option) => (
                      <option key={`h-${option.id}`} value={`host:${option.id}`}>
                        {option.label}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredRows.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">
              {rows.length === 0
                ? "Belum ada pemain yang mendaftar melalui tautan referral host."
                : "Tidak ada data referral untuk host / klub / komunitas yang dipilih."}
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
                  {filteredRows.map((row) => (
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
  );
}
