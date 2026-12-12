"use client";

import {
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { formatStorageBytes } from "@/lib/storage/usage-core";
import type { StorageUsage, StorageUsageLevel } from "@/lib/storage/usage-types";

const BUCKET_LABELS: Record<string, string> = {
  avatars: "Avatar pemain",
  "match-proofs": "Bukti hasil",
  "match-results": "Foto bersama",
  "match-evidence": "Bukti hasil",
  "community-logos": "Logo komunitas",
  "tournament-documents": "Dokumen turnamen",
};

const LEVEL_META: Record<
  StorageUsageLevel,
  {
    label: string;
    message: string;
    border: string;
    bar: string;
    badge: string;
    icon: typeof CheckCircle2;
    iconClass: string;
  }
> = {
  ok: {
    label: "Aman",
    message:
      "Penyimpanan masih aman. Tetap kompres foto sebelum mengunggah agar kapasitas bertahan lebih lama.",
    border: "border-emerald-200",
    bar: "bg-emerald-500",
    badge: "border-emerald-200 bg-emerald-50 text-emerald-700",
    icon: CheckCircle2,
    iconClass: "text-emerald-600",
  },
  warning: {
    label: "Hampir penuh",
    message:
      "Penyimpanan hampir penuh. Kompres foto baru atau pindahkan file lama ke arsip sebelum kuota habis.",
    border: "border-amber-200",
    bar: "bg-amber-500",
    badge: "border-amber-200 bg-amber-50 text-amber-700",
    icon: AlertTriangle,
    iconClass: "text-amber-600",
  },
  critical: {
    label: "Kritis",
    message:
      "Penyimpanan kritis. Unggahan foto baru bisa gagal. Segera kosongkan atau pindahkan file lama.",
    border: "border-rose-200",
    bar: "bg-rose-500",
    badge: "border-rose-200 bg-rose-50 text-rose-700",
    icon: TriangleAlert,
    iconClass: "text-rose-600",
  },
};

export function StorageUsageCard({ usage }: { usage: StorageUsage }) {
  const meta = LEVEL_META[usage.level];
  const LevelIcon = meta.icon;
  const visibleBuckets = usage.buckets.filter(
    (bucket) => bucket.totalBytes > 0 || bucket.objectCount > 0
  );
  const width = Math.min(100, Math.max(0, usage.percent));

  return (
    <Card className={meta.border}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="h-5 w-5 text-matchpoin-navy" />
            Kapasitas Penyimpanan
          </CardTitle>
          <Badge variant="outline" className={`gap-1 ${meta.badge}`}>
            <LevelIcon className="h-3 w-3" />
            {meta.label}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-slate-800">
              {formatStorageBytes(usage.totalBytes)} dari{" "}
              {formatStorageBytes(usage.limitBytes)} terpakai
            </p>
            <p className="text-sm font-extrabold text-slate-900">
              {usage.percent.toLocaleString("id-ID", {
                maximumFractionDigits: 1,
              })}
              %
            </p>
          </div>
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(usage.percent)}
            aria-label="Pemakaian penyimpanan file"
          >
            <div
              className={`h-full rounded-full ${meta.bar}`}
              style={{ width: `${width}%` }}
            />
          </div>
          <p className={`flex items-start gap-1.5 text-xs ${meta.iconClass}`}>
            <LevelIcon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="text-slate-600">{meta.message}</span>
          </p>
        </div>

        {visibleBuckets.length > 0 && (
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Rincian per jenis file
            </p>
            <ul className="space-y-1.5">
              {visibleBuckets.map((bucket) => (
                <li
                  key={bucket.bucketId}
                  className="flex items-center justify-between gap-3 text-xs"
                >
                  <span className="truncate text-slate-600">
                    {BUCKET_LABELS[bucket.bucketId] ?? bucket.bucketId}
                  </span>
                  <span className="shrink-0 font-semibold text-slate-800">
                    {formatStorageBytes(bucket.totalBytes)}
                    <span className="ml-1 font-normal text-slate-400">
                      ({bucket.objectCount.toLocaleString("id-ID")} file)
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-[10px] text-slate-400">
          Batas mengikuti paket penyimpanan Supabase. Nilai bawaan 1 GB untuk
          paket gratis; sesuaikan bila paket berubah.
        </p>
      </CardContent>
    </Card>
  );
}