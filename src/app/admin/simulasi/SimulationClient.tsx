"use client";

import React, { useState } from "react";
import { FlaskConical, Info } from "lucide-react";
import { RatingCalculator } from "./rating-calculator";

export default function SimulationClient() {
  // Kalkulator rating: contoh default A 1000 vs B 1500.
  const [calcA, setCalcA] = useState(1000);
  const [calcB, setCalcB] = useState(1500);

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-6">
        <div>
          <div className="flex items-center gap-2">
            <FlaskConical className="h-5 w-5 text-matchpoin-navy" />
            <h1 className="font-heading text-2xl font-extrabold text-slate-900">
              Kalkulator MPR
            </h1>
          </div>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Hitung perkiraan perubahan MatchPoin Rating (MPR) v4 berdasarkan perbandingan rating kedua pemain.
          </p>
        </div>

        <div className="flex items-start gap-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-semibold">MPR – MatchPoin Rating v4 (Elo murni).</p>
            <p>
              Skala integer 0–4.999. Hanya menang/kalah yang dihitung:
              E = 1 / (1 + 10^((MPR lawan − MPR) / 1.000)), Δ = ROUND(130 × (skor − E)).
              Skor game tidak memengaruhi MPR.
            </p>
          </div>
        </div>

        <RatingCalculator
          ratingA={calcA}
          ratingB={calcB}
          onChangeA={setCalcA}
          onChangeB={setCalcB}
        />
      </div>
    </div>
  );
}
