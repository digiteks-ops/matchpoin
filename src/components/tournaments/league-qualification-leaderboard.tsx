"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PlayerName } from "@/components/players/player-name";
import { AlertCircle, Crown, Loader2, Medal, Trophy } from "lucide-react";
import { LEAGUE_CATEGORIES } from "@/lib/tournaments/league";
import {
  QUALIFICATION_SLOTS,
  qualificationClassOfRating,
  selectQualificationSlots,
} from "@/lib/tournaments/qualification-core.mjs";

interface Standing {
  entryId: string;
  name: string;
  cityName: string | null;
  wins: number;
  losses: number;
  matchesPlayed: number;
  gameDiff: number;
  rank: number;
  rating: number | null;
}

interface CategoryStanding extends Standing {
  category: string;
  categoryLabel: string;
}

const CLASS_OPTIONS = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
] as const;

type ClassFilter = (typeof CLASS_OPTIONS)[number]["value"];

const CLASS_NOTE: Record<ClassFilter, string> = {
  beginner:
    "Pemain dengan rating tertinggi setiap kategori bisa daftar ke Main Event. Slot setiap kategori adalah 8 pemain single atau 8 team doubles.",
  intermediate:
    "Pemain dengan rating tertinggi setiap kategori bisa daftar ke Main Event. Slot setiap kategori adalah 8 pemain single atau 8 team doubles.",
  advanced:
    "Kelas Advanced ditampilkan sebagai informasi. Pemain dengan rating tertinggi setiap kategori bisa daftar ke Main Event (slot setiap kategori adalah 8 pemain single atau 8 team doubles).",
};

/**
 * Leaderboard kualifikasi gabungan tiga kategori. Filter memakai kelas MPR
 * (Beginner / Intermediate / Advanced), bukan kategori tunggal/ganda. Delapan
 * besar Beginner dan delapan besar Intermediate setiap kategori lolos ke Main
 * Event.
 */
export function LeagueQualificationLeaderboard() {
  const [rows, setRows] = useState<CategoryStanding[]>([]);
  const [level, setLevel] = useState<ClassFilter>("beginner");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const categories = await Promise.all(
        LEAGUE_CATEGORIES.map(async (category) => {
          const response = await fetch(`/api/leagues/${encodeURIComponent(category.id)}`, {
            cache: "no-store",
          });
          const raw = await response.text();
          let payload: { standings?: Standing[]; message?: string } | null = null;
          try {
            payload = raw
              ? (JSON.parse(raw) as { standings?: Standing[]; message?: string })
              : null;
          } catch {
            payload = null;
          }
          if (!response.ok || !payload) {
            throw new Error(payload?.message || "Gagal memuat leaderboard kualifikasi.");
          }
          const standings = Array.isArray(payload.standings) ? payload.standings : [];
          return standings.map((row) => ({
            ...row,
            category: category.id,
            categoryLabel: category.label,
          }));
        })
      );
      setRows(categories.flat());
    } catch (err) {
      const msg =
        err instanceof Error && !/unexpected token|json|doctype/i.test(err.message)
          ? err.message
          : "Gagal memuat leaderboard kualifikasi.";
      setError(msg);
      setRows([]);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sections = useMemo(() => {
    return LEAGUE_CATEGORIES.map((category) => {
      const categoryRows = rows
        .filter((row) => row.category === category.id)
        .sort((a, b) => a.rank - b.rank);
      const visible = categoryRows.filter(
        (row) => qualificationClassOfRating(row.rating) === level
      );
      // Slot Main Event: 8 besar Beginner + 8 besar Intermediate per kategori.
      return {
        category,
        rows: visible,
        qualified: selectQualificationSlots(categoryRows),
      };
    });
  }, [rows, level]);

  const hasAnyRow = rows.length > 0;
  const hasVisibleRow = sections.some((section) => section.rows.length > 0);

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Trophy className="h-5 w-5 text-matchpoin-navy" />
              Leaderboard Kualifikasi Turnamen
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              Klasemen dari pertandingan komunitas yang dicatat Host Komunitas dan hasilnya
              sudah dikonfirmasi. Pemain dengan rating tertinggi setiap kategori bisa daftar ke
              Main Event. Slot setiap kategori adalah {QUALIFICATION_SLOTS} pemain single atau{" "}
              {QUALIFICATION_SLOTS} team doubles.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-5">
        <div className="flex flex-wrap gap-1.5">
          {CLASS_OPTIONS.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="sm"
              variant={option.value === level ? "tennis" : "outline"}
              className={
                option.value === level
                  ? "text-[11px] font-bold text-matchpoin-navy"
                  : "text-[11px] font-semibold"
              }
              onClick={() => setLevel(option.value)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <p className="text-[11px] leading-relaxed text-slate-500">{CLASS_NOTE[level]}</p>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isLoading ? (
          <div className="flex flex-col items-center py-10 text-slate-400">
            <Loader2 className="mb-2 h-6 w-6 animate-spin text-matchpoin-navy" />
            <span className="text-xs">Memuat klasemen kualifikasi...</span>
          </div>
        ) : !hasAnyRow ? (
          <p className="py-8 text-center text-xs text-slate-500">
            Belum ada pertandingan kualifikasi yang dicatat Host Komunitas. Klasemen akan muncul
            setelah hasil pertandingan dikonfirmasi.
          </p>
        ) : !hasVisibleRow ? (
          <p className="py-8 text-center text-xs text-slate-500">
            Belum ada peserta kelas {CLASS_OPTIONS.find((option) => option.value === level)?.label}{" "}
            pada klasemen kualifikasi.
          </p>
        ) : (
          <div className="space-y-6">
            {sections.map(({ category, rows: categoryRows, qualified }) => {
              if (categoryRows.length === 0) return null;
              return (
                <div key={category.id} className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-heading text-sm font-bold text-slate-900">
                      {category.label}
                    </h3>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      {categoryRows.length} peserta
                    </span>
                  </div>
                  <div className="overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full table-fixed text-xs sm:text-sm">
                      <colgroup>
                        <col className="w-7 sm:w-10" />
                        <col />
                        <col className="hidden sm:table-column sm:w-14" />
                        <col className="w-11 sm:w-16" />
                        <col className="w-12 sm:w-16" />
                        <col className="w-14 sm:w-24" />
                      </colgroup>
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-left text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <th className="px-2 py-2 sm:px-3">#</th>
                          <th className="px-1.5 py-2 sm:px-3">Pemain / Tim</th>
                          <th className="hidden px-2 py-2 text-center sm:table-cell sm:px-3">Main</th>
                          <th className="whitespace-nowrap px-1 py-2 text-center sm:px-3">M-K</th>
                          <th className="whitespace-nowrap px-1 py-2 text-right sm:px-3">MPR</th>
                          <th className="whitespace-nowrap px-2 py-2 text-right sm:px-3">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {categoryRows.map((row, index) => {
                          const inSlots = qualified.has(row.entryId);
                          return (
                            <tr key={`${row.category}:${row.entryId}`} className="hover:bg-slate-50">
                              <td className="px-2 py-2.5 font-bold text-slate-500 tabular-nums sm:px-3">{index + 1}</td>
                              <td className="min-w-0 px-1.5 py-2.5 sm:px-3">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  {inSlots ? (
                                    <Crown className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0 text-matchpoin-tennis" />
                                  ) : (
                                    <Medal className="h-3.5 w-3.5 shrink-0 text-slate-300" />
                                  )}
                                  <span className="min-w-0 truncate font-semibold text-slate-900">
                                    <PlayerName name={row.name} />
                                  </span>
                                </div>
                                {row.cityName && (
                                  <div className="mt-0.5 truncate pl-5 text-[10px] text-slate-500">
                                    {row.cityName}
                                  </div>
                                )}
                              </td>
                              <td className="hidden px-2 py-2.5 text-center text-xs text-slate-600 tabular-nums sm:table-cell sm:px-3">
                                {row.matchesPlayed}
                              </td>
                              <td className="whitespace-nowrap px-1 py-2.5 text-center text-[11px] text-slate-600 tabular-nums sm:px-3 sm:text-xs">
                                {row.wins}-{row.losses}
                              </td>
                              <td className="whitespace-nowrap px-1 py-2.5 text-right font-bold text-slate-800 tabular-nums sm:px-3">
                                {row.rating === null ? "-" : Math.round(row.rating)}
                              </td>
                              <td className="whitespace-nowrap px-2 py-2.5 text-right sm:px-3">
                                {inSlots ? (
                                  <Badge variant="success" className="px-1.5 py-0.5 text-[9px] sm:px-2 sm:text-[10px]">
                                    Lolos
                                  </Badge>
                                ) : (
                                  <span className="text-[10px] text-slate-400">
                                    <span className="sm:hidden">Belum</span>
                                    <span className="hidden sm:inline">Belum lolos</span>
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <p className="text-[11px] leading-relaxed text-slate-500">
          Klasemen hanya menghitung hasil pertandingan yang sudah dikonfirmasi dan dicatat Host
          Komunitas. Peringkat ditentukan oleh MatchPoin Rating (MPR) tertinggi; kemenangan dan
          selisih game hanya menjadi penentu bila MPR sama.{" "}
          <Link href="/tournament" className="font-semibold text-matchpoin-navy hover:underline">
            Lihat halaman Turnamen
          </Link>
        </p>
      </CardContent>
    </Card>
  );
}