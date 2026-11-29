import assert from "node:assert/strict";
import test from "node:test";

import {
  formatPlayerName,
  formatPlayerNames,
  formatRatingValue,
  playerNameBase,
  playerNameInitials,
  PLAYER_NAME_FALLBACK,
} from "../../src/lib/players/player-name-core.mjs";

test("formatPlayerName menampilkan nama diikuti rating dalam tanda kurung", () => {
  assert.equal(formatPlayerName("Abdi Wahab", 1300), "Abdi Wahab (1300)");
  assert.equal(formatPlayerName("Rizky Tennis", "1250.6"), "Rizky Tennis (1251)");
});

test("rating tidak diketahui tidak menghasilkan tanda kurung kosong", () => {
  assert.equal(formatPlayerName("Abdi Wahab", null), "Abdi Wahab");
  assert.equal(formatPlayerName("Abdi Wahab", undefined), "Abdi Wahab");
  assert.equal(formatPlayerName("Abdi Wahab", ""), "Abdi Wahab");
  assert.equal(formatPlayerName("Abdi Wahab", "bukan-angka"), "Abdi Wahab");
  assert.equal(formatPlayerName("Abdi Wahab", NaN), "Abdi Wahab");
});

test("nama kosong memakai fallback", () => {
  assert.equal(formatPlayerName("", 1300), `${PLAYER_NAME_FALLBACK} (1300)`);
  assert.equal(formatPlayerName(null, 1300), `${PLAYER_NAME_FALLBACK} (1300)`);
  assert.equal(formatPlayerName("   ", 1300), `${PLAYER_NAME_FALLBACK} (1300)`);
  assert.equal(playerNameBase(null), PLAYER_NAME_FALLBACK);
});

test("formatRatingValue membulatkan rating", () => {
  assert.equal(formatRatingValue(1300), 1300);
  assert.equal(formatRatingValue(1300.4), 1300);
  assert.equal(formatRatingValue(1300.5), 1301);
  assert.equal(formatRatingValue(null), null);
  assert.equal(formatRatingValue(""), null);
  assert.equal(formatRatingValue("abc"), null);
});

test("formatPlayerNames menggabungkan tim dengan rating masing-masing", () => {
  assert.equal(
    formatPlayerNames([
      { name: "Abdi", rating: 1300 },
      { name: "Rizky", rating: 1250 },
    ]),
    "Abdi (1300) & Rizky (1250)"
  );
  assert.equal(formatPlayerNames(["Abdi", "Rizky"]), "Abdi & Rizky");
  assert.equal(formatPlayerNames([]), PLAYER_NAME_FALLBACK);
});

test("inisial dihitung dari nama tanpa rating", () => {
  assert.equal(playerNameInitials("Abdi Wahab"), "AW");
  assert.equal(playerNameInitials("Abdi Wahab (1300)"), "AW");
  assert.equal(playerNameInitials(""), PLAYER_NAME_FALLBACK.charAt(0));
});
