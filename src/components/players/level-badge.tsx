import { expLevelInfo } from "@/lib/players/exp-level-core.mjs";

interface LevelBadgeProps {
  /** Total EXP pemain (player_exp.total_exp / public_players.total_exp). */
  totalExp?: number | string | null;
  /** Alternatif bila level sudah dihitung di tempat lain. */
  level?: number | null;
  className?: string;
}

/**
 * Badge "Lv. N" di samping nama pemain. Level berasal dari EXP pertandingan
 * selesai dan sepenuhnya terpisah dari MPR (tennis rating).
 */
export function LevelBadge({ totalExp, level, className = "" }: LevelBadgeProps) {
  const resolved =
    level !== null && level !== undefined
      ? Number(level)
      : expLevelInfo(totalExp ?? 0).level;
  if (!Number.isFinite(resolved) || resolved < 1) return null;
  return (
    <span
      title={`Level ${resolved} (EXP pertandingan, terpisah dari MPR)`}
      aria-label={`Level ${resolved}`}
      className={`inline-flex shrink-0 items-center justify-center rounded border border-indigo-300 bg-indigo-50 px-1 text-[9px] font-bold leading-4 text-indigo-700 ${className}`}
    >
      Lv. {resolved}
    </span>
  );
}
