"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calculator, TrendingDown, TrendingUp } from "lucide-react";
import {
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  MPR_RELIABLE_MATCHES,
  calculateMatchRatings,
  mprCategoryLabel,
  mprFormatRating,
  mprReliabilityLabel,
} from "@/lib/rating/mpr-core.mjs";

interface RatingCalculatorProps {
  ratingA: number;
  ratingB: number;
  matchesA: number;
  matchesB: number;
  onChangeA: (value: number) => void;
  onChangeB: (value: number) => void;
  onChangeMatchesA: (value: number) => void;
  onChangeMatchesB: (value: number) => void;
}

function clampRating(value: number): number {
  if (!Number.isFinite(value)) return 3000;
  return Math.min(MPR_MAX_RATING, Math.max(MPR_MIN_RATING, Math.round(value)));
}

function clampMatches(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(999, Math.max(0, Math.round(value)));
}

function clampGames(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(99, Math.max(0, Math.round(value)));
}

function PerfRow({
  label,
  rating,
  performanceRating,
  gamePercentage,
  validMatches,
}: {
  label: string;
  rating: number;
  performanceRating: number | null;
  gamePercentage: number | null;
  validMatches: number;
}) {
  const delta =
    performanceRating === null ? null : Math.round(performanceRating - rating);
  const positive = (delta ?? 0) >= 0;
  const Icon = positive ? TrendingUp : TrendingDown;
  const toneClass =
    delta === null
      ? "border-slate-200 bg-slate-50"
      : positive
      ? "border-emerald-200 bg-emerald-50"
      : "border-rose-200 bg-rose-50";

  return (
    <div className={`rounded-xl border p-3 ${toneClass}`}>
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1 text-xl font-extrabold ${
            delta === null ? "text-slate-500" : positive ? "text-emerald-700" : "text-rose-700"
          }`}
        >
          <Icon className="h-4 w-4" />
          {performanceRating === null ? "—" : mprFormatRating(performanceRating)}
        </span>
        <span className="text-xs font-semibold text-slate-600">
          {delta === null ? "tidak dihitung" : `${delta > 0 ? "+" : ""}${delta} dari MPR`}
        </span>
      </div>
      <p className="mt-1 text-[10px] text-slate-500">
        Game {gamePercentage === null ? "—" : `${Math.round(gamePercentage * 100)}%`} ·{" "}
        {mprReliabilityLabel(validMatches)}
      </p>
    </div>
  );
}

/**
 * Kalkulator MPR v3: masukkan MPR kedua pemain dan skor game satu pertandingan.
 * Menampilkan MPR_laga (rating performa) tiap sisi, yaitu
 *   MPR_laga = MPR lawan + (persentase game − 0,5) × 4000.
 * MPR akhir pemain adalah rata-rata tertimbang riwayat, bukan MPR_laga tunggal.
 */
export function RatingCalculator({
  ratingA,
  ratingB,
  matchesA,
  matchesB,
  onChangeA,
  onChangeB,
  onChangeMatchesA,
  onChangeMatchesB,
}: RatingCalculatorProps) {
  const [gamesA, setGamesA] = useState(6);
  const [gamesB, setGamesB] = useState(4);

  const winnerSide: 1 | 2 | null =
    gamesA === gamesB ? null : gamesA > gamesB ? 1 : 2;

  const result = useMemo(() => {
    if (winnerSide === null) return null;
    return calculateMatchRatings({
      side1: {
        players: [{ userId: "A", rating: ratingA, validMatches: matchesA }],
        games: gamesA,
      },
      side2: {
        players: [{ userId: "B", rating: ratingB, validMatches: matchesB }],
        games: gamesB,
      },
      winnerSide,
    });
  }, [ratingA, ratingB, matchesA, matchesB, gamesA, gamesB, winnerSide]);

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Calculator className="h-4 w-4 text-matchpoin-navy" />
          Kalkulator MPR Satu Laga
        </CardTitle>
        <p className="text-xs text-slate-500">
          Masukkan MPR kedua pemain dan skor game. Kalkulator memakai rumus yang sama dengan
          pertandingan sungguhan: MPR lawan + (persentase game − 0,5) × 4.000.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-bold text-slate-800">
              Pemain A{" "}
              <Badge variant="outline" className="ml-1 text-[9px]">
                {mprCategoryLabel(ratingA)}
              </Badge>
            </p>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              MPR saat ini
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MPR_MIN_RATING}
              max={MPR_MAX_RATING}
              value={ratingA}
              onChange={(event) => onChangeA(clampRating(Number(event.target.value)))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 focus:border-matchpoin-navy focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Game menang
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={99}
                  value={gamesA}
                  onChange={(event) => setGamesA(clampGames(Number(event.target.value)))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-matchpoin-navy focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Laga valid
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={matchesA}
                  onChange={(event) => onChangeMatchesA(clampMatches(Number(event.target.value)))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-matchpoin-navy focus:outline-none"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-bold text-slate-800">
              Pemain B{" "}
              <Badge variant="outline" className="ml-1 text-[9px]">
                {mprCategoryLabel(ratingB)}
              </Badge>
            </p>
            <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              MPR saat ini
            </label>
            <input
              type="number"
              inputMode="numeric"
              min={MPR_MIN_RATING}
              max={MPR_MAX_RATING}
              value={ratingB}
              onChange={(event) => onChangeB(clampRating(Number(event.target.value)))}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 focus:border-matchpoin-navy focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Game menang
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={99}
                  value={gamesB}
                  onChange={(event) => setGamesB(clampGames(Number(event.target.value)))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-matchpoin-navy focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Laga valid
                </label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  value={matchesB}
                  onChange={(event) => onChangeMatchesB(clampMatches(Number(event.target.value)))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-matchpoin-navy focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {winnerSide === null ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            Skor tidak boleh seri. Pertandingan tenis selalu punya pemenang; isi skor game
            yang berbeda.
          </div>
        ) : result ? (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              Total game <strong>{result.totalGames}</strong>. Pemenang:{" "}
              <strong>Pemain {winnerSide === 1 ? "A" : "B"}</strong>.
              {result.validation.counted ? (
                <> Laga valid dan dihitung untuk MPR.</>
              ) : (
                <> Laga tidak dihitung: {result.validation.exclusionReason}.</>
              )}
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <PerfRow
                label="MPR laga Pemain A"
                rating={ratingA}
                performanceRating={result.side1.performanceRating}
                gamePercentage={result.side1.gamePercentage}
                validMatches={matchesA}
              />
              <PerfRow
                label="MPR laga Pemain B"
                rating={ratingB}
                performanceRating={result.side2.performanceRating}
                gamePercentage={result.side2.gamePercentage}
                validMatches={matchesB}
              />
            </div>

            {result.validation.isUpset && (
              <p className="text-[11px] font-semibold text-emerald-700">
                Upset: pemain berating lebih rendah menang dengan selisih ≥ 2.000.
              </p>
            )}
          </div>
        ) : null}

        <p className="text-[10px] leading-relaxed text-slate-400">
          MPR akhir pemain bukan MPR laga tunggal, melainkan rata-rata tertimbang maksimal 30
          laga valid terbaru (12 bulan). Status menjadi Terpercaya setelah{" "}
          {MPR_RELIABLE_MATCHES} laga valid.
        </p>
      </CardContent>
    </Card>
  );
}
