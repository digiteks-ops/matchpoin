"use client";

import React from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Users, Calendar, AlertTriangle, Activity, FlaskConical } from "lucide-react";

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
  errorMessage?: string | null;
  errorDetail?: string | null;
}

export default function AdminDashboardClient({ initialStats, errorMessage = null, errorDetail = null }: AdminDashboardClientProps) {
  const stats = initialStats;

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="container mx-auto space-y-8 px-4 sm:px-6">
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
            <CardTitle className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-matchpoin-navy" />
              Cepat Akses
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <Link href="/admin/settings?tab=users" className="p-4 rounded-xl border border-slate-200 hover:border-matchpoin-tense hover:shadow-sm transition-all text-center">
                <Users className="w-8 h-8 text-blue-600 mx-auto mb-2" />
                <p className="font-semibold text-slate-900">Manajemen Pengguna &amp; Pemain</p>
                <p className="text-xs text-slate-500 mt-1">Kelola role, rating, dan profil pemain</p>
              </Link>
              <Link href="/admin/settings?tab=matches" className="p-4 rounded-xl border border-slate-200 hover:border-matchpoin-tense hover:shadow-sm transition-all text-center">
                <Calendar className="w-8 h-8 text-amber-600 mx-auto mb-2" />
                <p className="font-semibold text-slate-900">Manajemen Pertandingan</p>
                <p className="text-xs text-slate-500 mt-1">Lihat status & sengketa</p>
              </Link>
              <Link href="/admin/simulasi" className="p-4 rounded-xl border border-slate-200 hover:border-matchpoin-tense hover:shadow-sm transition-all text-center">
                <FlaskConical className="w-8 h-8 text-rose-600 mx-auto mb-2" />
                <p className="font-semibold text-slate-900">Simulasi Kualifikasi</p>
                <p className="text-xs text-slate-500 mt-1">Prediksi juara &amp; rating</p>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}