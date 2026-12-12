import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  MPR_CALIBRATION_BADGE,
  MPR_CALIBRATION_MATCHES,
  mprCalibrationDescription,
  mprCalibrationRemaining,
  mprIsCalibrating,
} from "../../src/lib/rating/calibration-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("status Kalibrasi MPR berakhir setelah 3 pertandingan valid", () => {
  assert.equal(MPR_CALIBRATION_MATCHES, 3);
  assert.equal(MPR_CALIBRATION_BADGE, "K");

  assert.equal(mprIsCalibrating(0), true);
  assert.equal(mprIsCalibrating(1), true);
  assert.equal(mprIsCalibrating(2), true);
  assert.equal(mprIsCalibrating(3), false);
  assert.equal(mprIsCalibrating(12), false);

  // Nilai tidak valid dianggap belum punya pertandingan valid.
  assert.equal(mprIsCalibrating(null), true);
  assert.equal(mprIsCalibrating(undefined), true);
  assert.equal(mprIsCalibrating("abc"), true);
});

test("sisa pertandingan dan kalimat penjelas konsisten", () => {
  assert.equal(mprCalibrationRemaining(0), 3);
  assert.equal(mprCalibrationRemaining(2), 1);
  assert.equal(mprCalibrationRemaining(3), 0);
  assert.equal(mprCalibrationRemaining(9), 0);

  assert.match(mprCalibrationDescription(0), /3 pertandingan valid lagi/);
  assert.match(mprCalibrationDescription(2), /1 pertandingan valid lagi/);
  assert.match(mprCalibrationDescription(3), /sudah mengikuti hasil pertandingan valid/);
});

test("tanda Kalibrasi dipakai konsisten di semua halaman pemain", async () => {
  const surfaces = [
    "src/app/leaderboard/leaderboard-client.tsx",
    "src/components/players/player-card.tsx",
    "src/app/players/[id]/page.tsx",
    "src/app/(protected)/player/page.tsx",
    "src/app/(protected)/profile/page.tsx",
  ];

  for (const file of surfaces) {
    const source = await read(file);
    assert.match(
      source,
      /from "@\/components\/players\/calibration-badge"/,
      `${file} harus memakai komponen badge bersama`
    );
  }

  // Ambang 3 laga hanya boleh didefinisikan di satu modul.
  const badge = await read("src/components/players/calibration-badge.tsx");
  assert.match(badge, /mprIsCalibrating/);
  assert.doesNotMatch(badge, /=\s*3\b/);
});

test("beranda dan leaderboard menjelaskan MPR dari penilaian diri sendiri", async () => {
  const home = await read("src/app/page.tsx");
  // Beranda menjelaskan asal rating awal dan masa kalibrasi 3 pertandingan.
  assert.match(home, /penilaian diri sendiri/);
  assert.match(home, /Kalibrasi/);
  assert.match(home, /3x/);

  const leaderboard = await read("src/app/leaderboard/leaderboard-client.tsx");
  assert.match(leaderboard, /penilaian diri sendiri/);
  assert.match(leaderboard, /Kalibrasi/);
  assert.match(leaderboard, /3 pertandingan valid/);
  assert.doesNotMatch(leaderboard, /terpublish/);
});
