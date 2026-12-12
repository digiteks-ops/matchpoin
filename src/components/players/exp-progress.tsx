import { expLevelInfo } from "@/lib/players/exp-level-core.mjs";

interface ExpProgressProps {
  /** Total EXP pemain (player_exp.total_exp / public_players.total_exp). */
  totalExp: number | string | null | undefined;
  className?: string;
}

function formatExp(value: number): string {
  return value.toLocaleString("id-ID");
}

/**
 * Bar progres EXP menuju level berikutnya untuk halaman profil.
 * Mengikuti pola bar "Kelengkapan Profil" yang sudah ada. Level & EXP terpisah
 * dari MPR: "+20 EXP" didapat dari setiap match selesai dengan hasil valid.
 */
export function ExpProgress({ totalExp, className = "" }: ExpProgressProps) {
  const info = expLevelInfo(totalExp ?? 0);
  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex items-center justify-between text-xs">
        <span className="font-bold text-slate-800">Progres Level</span>
        <span className="font-extrabold text-matchpoin-navy font-heading">
          {info.isMaxLevel
            ? `Lv. ${info.level} (maksimum)`
            : `Lv. ${info.level} → Lv. ${info.nextLevel}`}
        </span>
      </div>

      <div
        className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden"
        role="progressbar"
        aria-valuenow={info.progressPct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Progres EXP level ${info.level}`}
      >
        <div
          className="bg-indigo-500 h-full rounded-full transition-all duration-500"
          style={{ width: `${info.progressPct}%` }}
        />
      </div>

      <p className="text-[11px] text-slate-500">
        {info.isMaxLevel ? (
          <>Level maksimum tercapai. Total EXP: <strong className="text-slate-700">{formatExp(info.totalExp)}</strong>.</>
        ) : (
          <>
            <strong className="text-slate-700">
              {formatExp(info.expIntoLevel)} / {formatExp(info.levelSpan)} EXP
            </strong>{" "}
            menuju Lv. {info.nextLevel} · kurang{" "}
            <strong className="text-slate-700">
              {info.matchesToNext} match
            </strong>{" "}
            lagi ({formatExp(info.expToNext)} EXP).
          </>
        )}
      </p>
      <p className="text-[11px] text-slate-400">
        +20 EXP per pertandingan selesai dengan hasil valid (termasuk sebagai host). EXP terpisah dari MPR.
      </p>
    </div>
  );
}
