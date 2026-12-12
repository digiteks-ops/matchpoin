/**
 * Player EXP & Level verification script.
 * Run with: npm run test:exp
 *
 * Kurva: Lv. L membutuhkan 50 * L * (L - 1) EXP.
 *   Lv. 1 = 0, Lv. 2 = 100 (5 match), Lv. 3 = 300 (+200), Lv. 100 = 495.000.
 */

import assert from "node:assert/strict";
import {
  EXP_PER_COMPLETED_MATCH,
  MAX_PLAYER_LEVEL,
  expLevelInfo,
  expRequiredForLevel,
  levelBadgeLabel,
  levelFromExp,
} from "../src/lib/players/exp-level-core.mjs";

const log = (label, value) => console.log(`PASS  ${label}: ${value}`);

// 1. Konstanta dasar
assert.equal(EXP_PER_COMPLETED_MATCH, 20);
assert.equal(MAX_PLAYER_LEVEL, 100);
log("EXP per match selesai", EXP_PER_COMPLETED_MATCH);

// 2. Ambang level sesuai spesifikasi
assert.equal(expRequiredForLevel(1), 0);
assert.equal(expRequiredForLevel(2), 100);
assert.equal(expRequiredForLevel(3), 300);
assert.equal(expRequiredForLevel(4), 600);
assert.equal(expRequiredForLevel(100), 495000);
log("Ambang Lv.1/2/3/4/100", "0/100/300/600/495000");

// 3. Kebutuhan tiap level naik bertahap (+100 EXP per level)
for (let l = 2; l <= MAX_PLAYER_LEVEL; l += 1) {
  const delta = expRequiredForLevel(l) - expRequiredForLevel(l - 1);
  assert.equal(delta, 100 * (l - 1));
}
log("Kenaikan bertahap", "+100 EXP per level");

// 4. Level dari EXP (termasuk tepat di batas dan satu di bawah batas)
assert.equal(levelFromExp(0), 1);
assert.equal(levelFromExp(99), 1);
assert.equal(levelFromExp(100), 2);
assert.equal(levelFromExp(299), 2);
assert.equal(levelFromExp(300), 3);
assert.equal(levelFromExp(599), 3);
assert.equal(levelFromExp(600), 4);
assert.equal(levelFromExp(494999), 99);
assert.equal(levelFromExp(495000), 100);
assert.equal(levelFromExp(99999999), 100);
assert.equal(levelFromExp(null), 1);
assert.equal(levelFromExp(-5), 1);
log("levelFromExp batas", "OK");

// 5. Level konsisten dengan jumlah match (+20 EXP per match)
for (let matches = 0; matches <= 5000; matches += 1) {
  const exp = matches * EXP_PER_COMPLETED_MATCH;
  assert.equal(levelFromExp(exp), levelFromExp(exp));
  const info = expLevelInfo(exp);
  assert.ok(info.level >= 1 && info.level <= 100);
  assert.ok(info.progressPct >= 0 && info.progressPct <= 100);
  if (!info.isMaxLevel) {
    assert.equal(info.currentLevelExp + info.expIntoLevel, exp);
    assert.equal(info.expIntoLevel + info.expToNext, info.levelSpan);
    assert.ok(expRequiredForLevel(info.level) <= exp);
    assert.ok(expRequiredForLevel(info.level + 1) > exp);
  }
}
log("Konsistensi 0–5000 match", "OK");

// 6. Lv. 2 tercapai tepat setelah 5 match
assert.equal(levelFromExp(4 * EXP_PER_COMPLETED_MATCH), 1);
assert.equal(levelFromExp(5 * EXP_PER_COMPLETED_MATCH), 2);
log("Lv. 2 setelah 5 match", "OK");

// 7. Progres menuju level berikutnya
const info = expLevelInfo(150); // Lv. 2, 50/200 menuju Lv. 3
assert.equal(info.level, 2);
assert.equal(info.nextLevel, 3);
assert.equal(info.expIntoLevel, 50);
assert.equal(info.expToNext, 150);
assert.equal(info.levelSpan, 200);
assert.equal(info.progressPct, 25);
assert.equal(info.matchesToNext, 8); // ceil(150/20)
log("Progres Lv. 2 @150 EXP", `${info.progressPct}% (kurang ${info.matchesToNext} match)`);

// 8. Level maksimum
const max = expLevelInfo(500000);
assert.equal(max.level, 100);
assert.equal(max.isMaxLevel, true);
assert.equal(max.nextLevel, null);
assert.equal(max.progressPct, 100);
assert.equal(max.matchesToNext, 0);
log("Lv. 100 (maksimum)", "OK");

// 9. Label badge
assert.equal(levelBadgeLabel(0), "Lv. 1");
assert.equal(levelBadgeLabel(300), "Lv. 3");
log("Label badge", levelBadgeLabel(2500));

console.log("\nSemua pemeriksaan Player EXP & Level lulus.");
