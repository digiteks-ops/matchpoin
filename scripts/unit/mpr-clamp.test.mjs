// Phase 2 audit (Part A): skala MPR resmi 0-4999 dijepit di mesin rating.
// Hasil yang seharusnya mendorong rating di bawah 0 atau di atas 4999 harus
// tetap berada di dalam skala (clamp), dan konstanta bersama MPR_MIN/MPR_MAX
// harus sama dengan batas kanonik mpr-core.
import assert from "node:assert/strict";
import test from "node:test";

import {
  MPR_MIN,
  MPR_MAX,
  MPR_MIN_RATING,
  MPR_MAX_RATING,
  mprClampRating,
} from "../../src/lib/rating/mpr-core.mjs";

test("MPR_MIN/MPR_MAX adalah alias batas skala kanonik", () => {
  assert.equal(MPR_MIN, 0);
  assert.equal(MPR_MAX, 4999);
  assert.equal(MPR_MIN, MPR_MIN_RATING);
  assert.equal(MPR_MAX, MPR_MAX_RATING);
});

test("rating di bawah 0 dijepit ke 0", () => {
  assert.equal(mprClampRating(-1), 0);
  assert.equal(mprClampRating(-65), 0);
  assert.equal(mprClampRating(-5000), 0);
});

test("rating di atas 4999 dijepit ke 4999", () => {
  assert.equal(mprClampRating(5000), 4999);
  assert.equal(mprClampRating(6000), 4999);
  assert.equal(mprClampRating(99999), 4999);
});

test("rating di dalam skala tidak berubah (pembulatan tetap)", () => {
  assert.equal(mprClampRating(1500), 1500);
  assert.equal(mprClampRating(2500.4), 2500);
  assert.equal(mprClampRating(2500.6), 2501);
  assert.equal(mprClampRating(4999), 4999);
});

test("nilai non-numerik jatuh ke batas bawah skala", () => {
  assert.equal(mprClampRating(null), 0);
  assert.equal(mprClampRating(undefined), 0);
  assert.equal(mprClampRating("abc"), 0);
});

test("delta besar dari rating rendah/high tetap dalam skala", () => {
  // Pemenang dengan rating 50 kalah dari lawan 4990: delta +65 -> 115.
  assert.equal(mprClampRating(50 + 65), 115);
  // Kalah dengan delta -6500 dari 4999 tidak mungkin turun di bawah 0.
  assert.equal(mprClampRating(4999 - 6500), 0);
});
