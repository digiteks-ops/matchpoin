"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Pagination } from "@/components/ui/pagination";
import {
  Users,
  Calendar,
  AlertTriangle,
  Activity,
  FlaskConical,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  ShieldAlert,
} from "lucide-react";
import { formatIndonesianDate, formatIndonesianTime } from "@/lib/utils";
import type { AdminActivityItem } from "@/lib/supabase/admin-service";
import type { StorageUsage } from "@/lib/storage/usage-types";
import { StorageUsageCard } from "./storage-usage-card";

interface StatCardProps {
  icon: React.ReactNode;
  label: string;
  value: number | string;
  href?: string;
  color: string;
}

function StatCard({ icon, label, value, href, color }: StatCardProps) {
  return (
    <Card className="border-slate-200 hover:shadow-md transition-shadow">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-semibold text-slate-600">{label}</CardTitle>
          <div className={`p-2 rounded-lg bg-${color}-100`}>{icon}</div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="text-3xl font-extrabold font-heading text-slate-900">{value}</div>
        {href && (
          <Link href={href} className="mt-2 inline-block text-xs font-semibold text-slate-600 hover:text-matchpoin-navy">
            Lihat detail →
          </Link>
        )}
      </CardContent>
    </Card>
  );
}

interface AdminDashboardClientProps {
  initialStats: {
    totalUsers: number;
    activePlayers: number;
    totalMatches: number;
  };
  initialActivity: AdminActivityItem[];
  activityPage: number;
  activityPageSize: number;
  activityTotal: number;
  activityQuery?: string;
  errorMessage?: string | null;
  errorDetail?: string | null;
  storageUsage?: StorageUsage | null;
}

export default function AdminDashboardClient({
  initialStats,
  initialActivity,
  activityPage,
  activityPageSize,
  activityTotal,
  activityQuery = "",
  errorMessage = null,
  errorDetail = null,
  storageUsage = null,
}: AdminDashboardClientProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(activityQuery);
  const stats = initialStats;
  const activity = initialActivity;
  const activityTotalPages = Math.max(
    1,
    Math.ceil(activityTotal / Math.max(1, activityPageSize))
  );

  const getStatusBadge = (status: string) => {
    if (status === "confirmed") {
      return (
        <Badge variant="success" className="gap-1">
          <CheckCircle2 className="w-3 h-3" />
          Disetujui
        </Badge>
      );
    }
    if (status === "pending" || status === "invited") {
      return (
        <Badge variant="secondary" className="gap-1">
          <Clock className="w-3 h-3" />
          {status === "invited" ? "Diundang" : "Menunggu"}
        </Badge>
      );
    }
    return (
      <Badge variant="destructive" className="gap-1">
        <XCircle className="w-3 h-3" />
        {status === "cancelled" ? "Dibatalkan" : "Ditolak"}
      </Badge>
    );
  };

  const activityHrefForPage = (target: number) => {
    const params = new URLSearchParams();
    if (activityQuery) params.set("activityQ", activityQuery);
    if (target > 1) params.set("activityPage", String(target));
    const qs = params.toString();
    return qs ? `/admin?${qs}` : "/admin";
  };

  const handleSearchSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const q = searchInput.trim();
    router.push(q ? `/admin?activityQ=${encodeURIComponent(q)}` : "/admin");
  };

  const handleResetSearch = () => {
    setSearchInput("");
    router.push("/admin");
  };

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-extrabold font-heading text-slate-900">Dasbor Admin</h1>
            <p className="text-slate-600 mt-1 text-sm">Ringkasan operasional platform MATCHPOIN.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/matches/new">
              <Button variant="outline" className="font-bold">
                Buat Pertandingan
              </Button>
            </Link>
          </div>
        </div>

        {errorMessage && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="flex-1">
              <p className="font-semibold">Data admin belum lengkap.</p>
              <p className="mt-1 text-xs">{errorMessage}</p>
              {errorDetail && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[11px] font-semibold underline">
                    Detail teknis
                  </summary>
                  <p className="mt-1 break-words rounded bg-white/60 p-2 font-mono text-[10px] text-amber-900">
                    {errorDetail}
                  </p>
                </details>
              )}
            </div>
            <Link href="/admin" className="text-xs font-bold underline">
              Muat ulang
            </Link>
          </div>
        )}

        {storageUsage && <StorageUsageCard usage={storageUsage} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          <StatCard
            icon={<Users className="w-5 h-5 text-blue-600" />}
            label="Total Pengguna Terdaftar"
            value={stats.totalUsers}
            href="/admin/settings?tab=users"
            color="blue"
          />
          <StatCard
            icon={<Users className="w-5 h-5 text-emerald-600" />}
            label="Pemain Aktif (Publik)"
            value={stats.activePlayers}
            href="/admin/settings?tab=users"
            color="emerald"
          />
          <StatCard
            icon={<Calendar className="w-5 h-5 text-amber-600" />}
            label="Total Pertandingan"
            value={stats.totalMatches}
            href="/admin/settings?tab=matches"
            color="amber"
          />
        </div>

        <Card className="border-slate-200">
          <CardHeader>
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <CardTitle className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-matchpoin-navy" />
                Aktivitas Persetujuan Terbaru
              </CardTitle>
              <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[240px] flex-1 sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <Input
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder="Cari nama host, nama player, judul..."
                    className="pl-9 bg-slate-50 border-slate-200 text-sm"
                  />
                </div>
                <Button type="submit" size="sm">
                  Cari
                </Button>
                {activityQuery && (
                  <Button type="button" variant="outline" size="sm" onClick={handleResetSearch}>
                    Reset
                  </Button>
                )}
              </form>
            </div>
          </CardHeader>
          <CardContent>
            {activity.length === 0 ? (
              <p className="py-4 text-sm text-slate-500">
                {activityQuery
                  ? `Tidak ada aktivitas yang cocok dengan "${activityQuery}".`
                  : "Belum ada aktivitas permohonan atau persetujuan pertandingan."}
              </p>
            ) : (
              <>
                <div className="divide-y divide-slate-100">
                  {activity.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between"
                    >
                      <div className="flex items-start gap-3">
                        <div className="pt-0.5">{getStatusBadge(item.status)}</div>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Link
                              href={`/matches/${item.matchId}`}
                              className="font-semibold text-slate-900 hover:text-matchpoin-navy hover:underline"
                            >
                              {item.matchTitle}
                            </Link>
                            <Badge variant="outline" className="text-[10px]">
                              {item.matchTypeLabel}
                            </Badge>
                            <Badge variant="secondary" className="text-[10px]">
                              {item.matchKindLabel}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-700">
                            <span className="font-semibold">Pemain:</span>{" "}
                            {item.player.name || item.player.email || "Pemain"} —{" "}
                            <span className="font-medium text-matchpoin-navy">
                              {item.requestSummary}
                            </span>
                          </p>
                          <p className="text-xs text-slate-500">
                            <span className="font-semibold text-slate-600">Host:</span>{" "}
                            {item.host.name || item.host.email || "Host"} •{" "}
                            {formatIndonesianDate(item.createdAt, {
                              weekday: "short",
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}{" "}
                            {formatIndonesianTime(item.createdAt)} WITA
                          </p>
                          {item.reason && (
                            <p className="text-xs italic text-slate-600">
                              Alasan: {item.reason}
                            </p>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="border-t border-slate-100 pt-4">
                  <Pagination
                    page={activityPage}
                    totalPages={activityTotalPages}
                    hrefForPage={activityHrefForPage}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-matchpoin-navy" />
              Cepat Akses
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Link href="/admin/settings?tab=users" className="p-4 rounded-xl border border-slate-200 hover:border-matchpoin-tense hover:shadow-sm transition-all text-center">
                <Users className="w-8 h-8 text-blue-600 mx-auto mb-2" />
                <p className="font-semibold text-slate-900">Manajemen User</p>
                <p className="text-xs text-slate-500 mt-1">Kelola role, rating, profil, dan hapus akun</p>
              </Link>
              <Link href="/admin/settings?tab=matches" className="p-4 rounded-xl border border-slate-200 hover:border-matchpoin-tense hover:shadow-sm transition-all text-center">
                <Calendar className="w-8 h-8 text-amber-600 mx-auto mb-2" />
                <p className="font-semibold text-slate-900">Manajemen Pertandingan</p>
                <p className="text-xs text-slate-500 mt-1">Lihat status & sengketa</p>
              </Link>
              <Link href="/admin/sengketa" className="p-4 rounded-xl border border-slate-200 hover:border-matchpoin-tense hover:shadow-sm transition-all text-center">
                <ShieldAlert className="w-8 h-8 text-red-600 mx-auto mb-2" />
                <p className="font-semibold text-slate-900">Tinjauan Sengketa</p>
                <p className="text-xs text-slate-500 mt-1">Tinjau sanggahan & putuskan hasil pertandingan</p>
              </Link>
              <Link href="/admin/simulasi" className="p-4 rounded-xl border border-slate-200 hover:border-matchpoin-tense hover:shadow-sm transition-all text-center">
                <FlaskConical className="w-8 h-8 text-rose-600 mx-auto mb-2" />
                <p className="font-semibold text-slate-900">Kalkulator MPR</p>
                <p className="text-xs text-slate-500 mt-1">Simulasi perubahan rating</p>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
