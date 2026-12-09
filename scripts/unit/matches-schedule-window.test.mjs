import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import {
  MATCH_LIST_WINDOW_DAYS,
  addDaysToDate,
  buildDateStrip,
  matchListEndDate,
} from "../../src/lib/matches/schedule-window-core.mjs";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

test("addDaysToDate berpindah hari, bulan, dan tahun", () => {
  assert.equal(addDaysToDate("2026-12-09", 0), "2026-12-09");
  assert.equal(addDaysToDate("2026-12-09", 12), "2026-12-21");
  assert.equal(addDaysToDate("2026-12-31", 1), "2027-01-01");
  assert.equal(addDaysToDate("2027-02-28", 1), "2027-03-01");
  assert.equal(addDaysToDate("2028-02-28", 1), "2028-02-29");
  assert.equal(addDaysToDate("2026-01-01", -1), "2025-12-31");
});

test("addDaysToDate menolak input yang tidak valid", () => {
  assert.equal(addDaysToDate("bukan-tanggal", 1), null);
  assert.equal(addDaysToDate(null, 1), null);
  assert.equal(addDaysToDate("2026-12-09", "x"), null);
});

test("pemilih hari dimulai hari ini dan memuat 16 hari ke depan", () => {
  const strip = buildDateStrip("2026-12-09");
  assert.equal(MATCH_LIST_WINDOW_DAYS, 17);
  assert.equal(strip.length, 17);
  assert.deepEqual(strip[0], {
    date: "2026-12-09",
    weekday: "Rab",
    day: "9",
    month: "Des",
    isToday: true,
  });
  assert.equal(strip[16].date, "2026-12-25");
  assert.equal(strip[16].isToday, false);
  // 2026-12-25 adalah Jumat.
  assert.equal(strip[16].weekday, "Jum");
});

test("buildDateStrip menghormati jumlah hari dan input rusak", () => {
  assert.equal(buildDateStrip("2026-12-09", { days: 1 }).length, 1);
  assert.deepEqual(buildDateStrip("bukan-tanggal"), []);
  assert.deepEqual(buildDateStrip("2026-12-09", { days: 0 }), []);
});

test("matchListEndDate adalah hari ke-17 dari jendela", () => {
  assert.equal(matchListEndDate("2026-12-09"), "2026-12-25");
  assert.equal(matchListEndDate("2026-12-31"), "2027-01-16");
});

test("halaman /matches memakai jendela hari ini + 16 hari", async () => {
  const page = await read("src/app/matches/page.tsx");
  assert.match(page, /matchListEndDate\(today\)/);
  assert.match(page, /getOpenMatches\([\s\S]{0,80}?endDate/);

  const browser = await read("src/components/matches/match-browser.tsx");
  // Strip dibangun dari seluruh jendela lalu dipotong sesuai lebar baris.
  assert.match(browser, /buildDateStrip\(today, \{ days: MAX_STRIP_DAYS \}\)/);
  assert.match(browser, /MAX_STRIP_DAYS = MATCH_LIST_WINDOW_DAYS/);
  // Hari ini menjadi pilihan awal saat tidak ada tanggal di URL.
  assert.match(browser, /initialDate[\s\S]{0,200}?: today/);
});
