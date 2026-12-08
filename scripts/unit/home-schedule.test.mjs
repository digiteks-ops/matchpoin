import assert from "node:assert/strict";
import test from "node:test";

import {
  clockLabel,
  dateLabel,
  ratingRangeLabel,
  participantsSummary,
  buildScheduleCard,
  selectScheduleCards,
} from "../../src/lib/matches/home-schedule-core.mjs";

const participant = (userId, status, isOrganizer = false) => ({
  user_id: userId,
  is_organizer: isOrganizer,
  team: 1,
  metadata: { status },
});

const match = (overrides = {}) => ({
  id: "m-1",
  title: "Ganda di PLN",
  match_date: "2099-12-04",
  start_time: "16:00:00",
  status: "open",
  is_private: false,
  max_players: 4,
  organizer_id: "u-1",
  metadata: {
    category: "mens_doubles",
    court_name: "PLN",
    court_city: "Makassar",
    end_time: "17:30:00",
    min_rating: 1200,
    max_rating: 1900,
  },
  tennis_courts: null,
  match_participants: [participant("u-1", "confirmed", true), participant("u-2", "confirmed")],
  ...overrides,
});

test("jam dan tanggal ditulis dalam format Indonesia", () => {
  assert.equal(clockLabel("16:00:00"), "16.00");
  assert.equal(clockLabel("09:05"), "09.05");
  assert.equal(clockLabel("25:00"), null);
  assert.equal(clockLabel(null), null);

  assert.equal(dateLabel("2099-12-04").full, "Jum, 4 Des");
  assert.equal(dateLabel("2099-01-01").full, "Kam, 1 Jan");
  assert.equal(dateLabel("bukan-tanggal"), null);
});

test("rentang MPR menyebut batas yang benar-benar dipakai", () => {
  // Audit 2026-12 P1-8: pemisah ribuan id-ID ("1.200", bukan "1200").
  // Phase 2 audit: MPR adalah rekomendasi host — label "Disarankan MPR";
  // rentang default 0–4999 berarti "Semua level".
  assert.equal(ratingRangeLabel(1200, 1900), "Disarankan MPR 1.200–1.900");
  assert.equal(ratingRangeLabel(1200, 0), "Disarankan MPR ≥ 1.200");
  assert.equal(ratingRangeLabel(0, 1900), "Disarankan MPR ≤ 1.900");
  assert.equal(ratingRangeLabel(0, 0), "Semua level");
  assert.equal(ratingRangeLabel(0, 4999), "Semua level");
});

test("ringkasan pemain menghitung peserta terkonfirmasi saja", () => {
  const withPending = match({
    match_participants: [
      participant("u-1", "confirmed", true),
      participant("u-2", "pending"),
      participant("u-3", "cancelled"),
    ],
  });
  assert.equal(participantsSummary(withPending), "1/4 terisi");
  assert.equal(
    participantsSummary(
      match({
        max_players: 2,
        match_participants: [participant("u-1", "confirmed", true), participant("u-2", "confirmed")],
      })
    ),
    "2/2 · penuh"
  );
});

test("kartu jadwal memuat semua keterangan yang dibaca pemain", () => {
  const card = buildScheduleCard(match(), "/matches/m-1");

  assert.equal(card.href, "/matches/m-1");
  assert.equal(card.tag, "Slot Terbuka");
  assert.equal(card.tone, "open");
  assert.equal(card.title, "Ganda di PLN");
  assert.equal(card.category, "Ganda Putra");
  assert.equal(card.date, "Jum, 4 Des");
  assert.equal(card.time, "16.00–17.30 WITA");
  assert.equal(card.court, "PLN · Makassar");
  assert.equal(card.ratingRange, "Disarankan MPR 1.200–1.900");
  assert.equal(card.players, "2/4 terisi");

  // Laga penuh memakai label berbeda supaya tidak terbaca "masih bisa join".
  assert.equal(buildScheduleCard(match({ status: "full" }), "/x").tag, "Penuh");
});

test("kartu tetap masuk akal saat metadata lapangan belum diisi", () => {
  const card = buildScheduleCard(
    match({ metadata: { category: "mens_singles" }, match_date: null, start_time: null }),
    "/matches/m-1"
  );
  assert.equal(card.court, "Lapangan menyusul");
  assert.equal(card.date, "Tanggal menyusul");
  assert.equal(card.time, "Jam menyusul");
});

test("beranda hanya menampilkan laga publik mendatang, terdekat lebih dulu", () => {
  const now = new Date("2099-12-01T00:00:00+08:00");
  const cards = selectScheduleCards(
    [
      match({ id: "jauh", match_date: "2099-12-20" }),
      match({ id: "dekat", match_date: "2099-12-02" }),
      match({ id: "privat", is_private: true, match_date: "2099-12-03" }),
      match({ id: "lewat", match_date: "2099-11-30" }),
    ],
    { limit: 3, now }
  );

  assert.deepEqual(
    cards.map((card) => card.id),
    ["dekat", "jauh"]
  );
  // Laga privat tidak boleh bocor ke beranda publik walau RLS meloloskannya.
  assert.ok(!cards.some((card) => card.id === "privat"));
});

test("beranda membuang laga seed/uji (T2 cleanup)", () => {
  const now = new Date("2099-12-01T00:00:00+08:00");
  const cards = selectScheduleCards(
    [
      match({
        id: "seed",
        match_date: "2099-12-02",
        metadata: { category: "mens_doubles", seed: "dummy" },
      }),
      match({ id: "nyata", match_date: "2099-12-03" }),
    ],
    { limit: 3, now }
  );

  assert.deepEqual(
    cards.map((card) => card.id),
    ["nyata"]
  );
});