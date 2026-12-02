import { Trophy } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DEFAULT_COURT_SWITCH_AT, DEFAULT_RACE_TO_SCORE } from "@/lib/matches/constants";

export interface MatchRule {
  label: string;
  text: string;
}

/**
 * Aturan & saran format pertandingan dalam satu sumber, dipakai halaman detail
 * laga dan form buat pertandingan.
 */
export function matchRules({
  raceToScore = DEFAULT_RACE_TO_SCORE,
  courtSwitchAt = DEFAULT_COURT_SWITCH_AT,
}: { raceToScore?: number; courtSwitchAt?: number } = {}): MatchRule[] {
  return [
    { label: "Game scoring", text: "15–30–40–Game." },
    {
      label: "No deuce",
      text: "Tidak ada advantage/deuce. Jika skor 40–40, poin berikutnya menentukan pemenang game.",
    },
    { label: "Saran format", text: `Race to ${raceToScore} poin (tidak wajib).` },
    {
      label: "Saran court change",
      text: `Bertukar sisi lapangan saat salah satu pihak mencapai ${courtSwitchAt} poin (tidak wajib).`,
    },
  ];
}

export interface MatchRulesCardProps {
  raceToScore?: number;
  courtSwitchAt?: number;
  /** "compact" untuk blok ringkas di dalam form, "detailed" untuk kartu penuh. */
  variant?: "compact" | "detailed";
}

export function MatchRulesCard({
  raceToScore = DEFAULT_RACE_TO_SCORE,
  courtSwitchAt = DEFAULT_COURT_SWITCH_AT,
  variant = "detailed",
}: MatchRulesCardProps) {
  const rules = matchRules({ raceToScore, courtSwitchAt });

  if (variant === "compact") {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-matchpoin-navy">
            <Trophy className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-900">Aturan pertandingan</p>
            <div className="mt-3 grid gap-2 text-xs text-slate-600 sm:grid-cols-2">
              {rules.map((rule) => (
                <p key={rule.label}>
                  <span className="font-semibold text-slate-800">{rule.label}:</span> {rule.text}
                </p>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Aturan Pertandingan</CardTitle>
        <CardDescription className="text-xs">
          Saran format di bawah ini tidak mengikat. Host bebas memakai format lain; skor tidak memengaruhi MPR.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <ul className="list-inside list-disc space-y-1.5 text-xs text-slate-700">
          {rules.map((rule) => (
            <li key={rule.label}>
              <span className="font-semibold">{rule.label}:</span> {rule.text}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
