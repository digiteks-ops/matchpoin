"use client";

import React, { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Calculator, TrendingDown, TrendingUp } from "lucide-react";
import {
  MPR_K_FACTOR,
  MPR_MAX_RATING,
  MPR_MIN_RATING,
  mprCategoryLabel,
  mprClampRating,
  mprExpectedScore,
  mprFormatRating,
  mprRatingDelta,
} from "@/lib/rating/mpr-core.mjs";

interface RatingCalculatorProps {
  ratingA: number;
  ratingB: number;
  onChangeA: (value: number) => void;
  onChangeB: (value: number) => void;
}

type WinnerSide = "A" | "B";

function DeltaRow({
  label,
  rating,
  opponentRating,
  won,
}: {
  label: string;
  rating: number;
  opponentRating: number;
  won: boolean;
}) {
  const expected = mprExpectedScore(rating, opponentRating);
  const delta = mprRatingDelta(rating, opponentRating, won ? 1 : 0);
  const positive = delta >= 0;
  const Icon = positive ? TrendingUp : TrendingDown;

  return (
    <div
      className={`rounded-xl border p-3 ${
        positive ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"
      }`}
    >
      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      <div className="mt-1 flex items-baseline justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1 text-xl font-extrabold ${
            positive ? "text-emerald-700" : "text-rose-700"
          }`}
        >
          <Icon className="h-4 w-4" />
          {positive ? "+" : ""}
          {delta}
        </span>
        <span className="text-xs font-semibold text-slate-600">
          {mprFormatRating(rating)} → {mprFormatRating(mprClampRating(rating + delta))}
        </span>
      </div>
      <p className="mt-1 text-[10px] text-slate-500">
        Peluang menang {Math.round(expected * 100)}% · {won ? "menang" : "kalah"}
      </p>
    </div>
  );
}

/**
 * Kalkulator MPR v4: masukkan MPR kedua pemain dan pilih pemenang.
 *   E_A = 1 / (1 + 10 ^ ((R_B - R_A) / 1000))
 *   Delta A = ROUND(130 × (S_A - E_A))
 * Skor game tidak dipakai.
 */
export function RatingCalculator({
  ratingA,
  ratingB,
  onChangeA,
  onChangeB,
}: RatingCalculatorProps) {
  const [winner, setWinner] = useState<WinnerSide>("A");

  const expectedA = useMemo(() => mprExpectedScore(ratingA, ratingB), [ratingA, ratingB]);
  const deltaA = mprRatingDelta(ratingA, ratingB, winner === "A" ? 1 : 0);

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Calculator className="h-4 w-4 text-matchpoin-navy" />
          Kalkulator MPR Satu Laga
        </CardTitle>
        <p className="text-xs text-slate-500">
          Masukkan MPR kedua pemain dan pilih pemenang. Rumus Elo yang sama dipakai di
          pertandingan sungguhan; skor game tidak memengaruhi MPR.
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
              onChange={(event) =>
                onChangeA(mprClampRating(Number(event.target.value)))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 focus:border-matchpoin-navy focus:outline-none"
            />
            <p className="text-[10px] text-slate-500">
              Peluang menang {Math.round(expectedA * 100)}%
            </p>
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
              onChange={(event) =>
                onChangeB(mprClampRating(Number(event.target.value)))
              }
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-bold text-slate-900 focus:border-matchpoin-navy focus:outline-none"
            />
            <p className="text-[10px] text-slate-500">
              Peluang menang {Math.round((1 - expectedA) * 100)}%
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Pemenang
          </span>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1">
            {(["A", "B"] as WinnerSide[]).map((side) => (
              <button
                key={side}
                type="button"
                onClick={() => setWinner(side)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  winner === side
                    ? "bg-matchpoin-navy text-white"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                Pemain {side}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2">
          <DeltaRow
            label="Perubahan Pemain A"
            rating={ratingA}
            opponentRating={ratingB}
            won={winner === "A"}
          />
          <DeltaRow
            label="Perubahan Pemain B"
            rating={ratingB}
            opponentRating={ratingA}
            won={winner === "B"}
          />
        </div>

        <p className="text-[10px] leading-relaxed text-slate-400">
          K = {MPR_K_FACTOR}. Rating seimbang: pemenang +{MPR_K_FACTOR / 2}, kalah −
          {MPR_K_FACTOR / 2}. MPR dijepit ke skala {MPR_MIN_RATING}–{MPR_MAX_RATING}.
          {winner === "A" && deltaA === 0 ? " Perubahan 0 terjadi saat selisih MPR sangat besar." : ""}
        </p>
      </CardContent>
    </Card>
  );
}
