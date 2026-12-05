import {
  formatRatingValue,
  playerNameBase,
} from "@/lib/players/player-name-core.mjs";
import { LevelBadge } from "@/components/players/level-badge";

interface PlayerNameProps {
  /** Nama pemain apa adanya (tanpa rating). */
  name: string | null | undefined;
  /** MPR pemain; null berarti rating tidak diketahui. */
  rating?: number | string | null;
  /** Total EXP pemain; bila diisi, badge "Lv. N" tampil setelah nama. */
  totalExp?: number | string | null;
  className?: string;
  /** Kelas untuk bagian "(rating)" saja. */
  ratingClassName?: string;
}

/**
 * Satu komponen untuk menampilkan nama pemain beserta ratingnya:
 * `Abdi Wahab (1300)`. Dipakai di seluruh halaman supaya formatnya konsisten
 * dengan helper `formatPlayerName`.
 */
export function PlayerName({
  name,
  rating,
  totalExp,
  className,
  ratingClassName = "font-medium text-slate-500",
}: PlayerNameProps) {
  const value = formatRatingValue(rating);
  return (
    <span className={className}>
      {playerNameBase(name)}
      {value !== null && <span className={ratingClassName}> ({value})</span>}
      {totalExp !== null && totalExp !== undefined && (
        <> <LevelBadge totalExp={totalExp} className="align-middle" /></>
      )}
    </span>
  );
}
