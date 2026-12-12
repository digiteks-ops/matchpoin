// Kurva Player EXP & Level MATCHPOIN — satu sumber kebenaran untuk UI.
//
// EXP hanya berasal dari pertandingan selesai yang hasilnya valid: +20 EXP per
// pemain per match (termasuk host). Sistem ini sepenuhnya terpisah dari MPR
// (tennis rating): EXP tidak memengaruhi rating maupun matchmaking.
//
// Kurva level (progressive, level 1–100):
//   Lv. 1 = 0 EXP
//   Lv. 2 = 100 EXP (5 match)
//   Lv. 3 = 300 EXP (tambahan 200 EXP)
//   Lv. L = 50 * L * (L - 1) EXP  → kebutuhan tiap level naik +100 EXP.
//   Lv. 100 = 495.000 EXP (level maksimum).

export const EXP_PER_COMPLETED_MATCH = 20;
export const MAX_PLAYER_LEVEL = 100;
export const EXP_LEVEL_STEP = 50;

function toExp(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.floor(n);
}

/** Total EXP yang dibutuhkan untuk mencapai level tertentu (1–100). */
export function expRequiredForLevel(level) {
  const l = Math.min(Math.max(Math.trunc(Number(level) || 1), 1), MAX_PLAYER_LEVEL);
  return EXP_LEVEL_STEP * l * (l - 1);
}

/** Level pemain (1–100) dari total EXP yang dikumpulkan. */
export function levelFromExp(totalExp) {
  const exp = toExp(totalExp);
  // Akar positif dari 50L^2 - 50L - exp <= 0  →  L = (1 + sqrt(1 + 4*exp/50)) / 2.
  let level = Math.floor((1 + Math.sqrt(1 + (4 * exp) / EXP_LEVEL_STEP)) / 2);
  // Koreksi galat floating point di sekitar batas level.
  while (level < MAX_PLAYER_LEVEL && expRequiredForLevel(level + 1) <= exp) level += 1;
  while (level > 1 && expRequiredForLevel(level) > exp) level -= 1;
  return Math.min(Math.max(level, 1), MAX_PLAYER_LEVEL);
}

/**
 * Rincian progres level untuk tampilan: level saat ini, EXP menuju level
 * berikutnya, persentase progres, dan perkiraan jumlah match yang kurang.
 */
export function expLevelInfo(totalExp) {
  const exp = toExp(totalExp);
  const level = levelFromExp(exp);
  const isMaxLevel = level >= MAX_PLAYER_LEVEL;
  const currentLevelExp = expRequiredForLevel(level);
  const nextLevelExp = isMaxLevel ? null : expRequiredForLevel(level + 1);
  const expIntoLevel = exp - currentLevelExp;
  const levelSpan = isMaxLevel ? 0 : nextLevelExp - currentLevelExp;
  const expToNext = isMaxLevel ? 0 : nextLevelExp - exp;
  const progressPct = isMaxLevel
    ? 100
    : Math.min(100, Math.max(0, Math.round((expIntoLevel / levelSpan) * 100)));
  return {
    totalExp: exp,
    level,
    nextLevel: isMaxLevel ? null : level + 1,
    isMaxLevel,
    currentLevelExp,
    nextLevelExp,
    expIntoLevel,
    expToNext,
    levelSpan,
    progressPct,
    matchesToNext: isMaxLevel ? 0 : Math.ceil(expToNext / EXP_PER_COMPLETED_MATCH),
  };
}

/** Teks badge level: "Lv. 12". */
export function levelBadgeLabel(totalExp) {
  return `Lv. ${levelFromExp(totalExp)}`;
}
