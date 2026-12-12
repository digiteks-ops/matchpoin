// MPR — MatchPoin Rating v4 (Elo murni berbasis menang/kalah).
//
// Skala integer 0 – 4.999. Satu sumber kebenaran untuk aplikasi Supabase,
// simulasi admin, dan skrip CLI/backfill.
//
// Rumus:
//   E_A = 1 / (1 + 10 ^ ((R_B - R_A) / 1000))
//   Delta A = ROUND(130 × (S_A - E_A))
//
// Hanya hasil menang/kalah yang memengaruhi MPR. Skor game, persentase game,
// selisih set, dan margin tidak pernah dipakai. Pertandingan dengan rating
// sama: pemenang +65, kalah -65.
//
// Singles: Elo individual.
// Doubles: rata-rata MPR kedua tim dihitung sebelum laga, satu delta Elo
// dihitung untuk tim, lalu delta yang sama diterapkan ke kedua pemenang dan
// delta negatif yang sama ke kedua yang kalah.
//
// Hanya hasil yang valid & terkonfirmasi yang memengaruhi MPR. Walkover (WO),
// retired, dibatalkan, skor tidak valid, dan duplikat tidak dihitung.

// ---------------------------------------------------------------------------
// Konstanta skala & algoritma
// ---------------------------------------------------------------------------

/** Batas bawah skala MPR (rating tidak pernah di bawah ini). */
export const MPR_MIN_RATING = 0;
/** Batas atas skala MPR. */
export const MPR_MAX_RATING = 4999;
/**
 * Alias nama pendek konstanta skala bersama (Phase 2 audit): gunakan
 * `MPR_MIN`/`MPR_MAX` di seluruh skema validasi, input UI, dan perhitungan
 * supaya tidak ada angka hardcoded lagi.
 */
export const MPR_MIN = MPR_MIN_RATING;
export const MPR_MAX = MPR_MAX_RATING;
/** Faktor K Elo. */
export const MPR_K_FACTOR = 130;
/** Pembagi selisih rating pada rumus Elo. */
export const MPR_DIFF_SCALE = 1000;
/** Poin untuk laga seimbang (K / 2). */
export const MPR_POINT_SWING = MPR_K_FACTOR / 2;
/** Versi algoritma yang disimpan di rating_history.algorithm_version. */
export const MPR_ALGORITHM_VERSION = 4;

/** Konfigurasi mesin yang disimpan bersama setiap baris riwayat. */
export const MPR_ENGINE_CONFIG = Object.freeze({
  algorithmVersion: MPR_ALGORITHM_VERSION,
  kFactor: MPR_K_FACTOR,
  diffScale: MPR_DIFF_SCALE,
  minRating: MPR_MIN_RATING,
  maxRating: MPR_MAX_RATING,
});

// ---------------------------------------------------------------------------
// Rating awal berdasarkan kategori pendaftaran
// ---------------------------------------------------------------------------

/** Rating awal default bila pemain tidak memilih kategori (Novice). */
export const MPR_DEFAULT_INITIAL_RATING = 1500;
/** Alias kompatibilitas: rating tampilan default pemain baru. */
export const MPR_STARTING_RATING = MPR_DEFAULT_INITIAL_RATING;
export const MPR_DEFAULT_RATING = MPR_DEFAULT_INITIAL_RATING;

/**
 * Rating awal per kategori pendaftaran. Lima kategori bisa dipilih saat
 * mendaftar: Novice, Beginner, Intermediate, Upper Intermediate, dan Advanced.
 * Setiap anchor sama dengan batas bawah rentang kategorinya di MPR_CATEGORIES,
 * sehingga pemain baru langsung berada di awal kategorinya sendiri.
 *
 * "newbie" dan "low-intermediate" bukan kategori lagi; keduanya hanya alias
 * baca untuk baris lama (lihat LEVEL_ALIASES) dan tidak pernah ditawarkan.
 */
export const MPR_INITIAL_RATINGS = {
  novice: 1500,
  beginner: 2500,
  intermediate: 3000,
  "upper-intermediate": 3500,
  advanced: 4000,
};

/** Pilihan kategori saat registrasi, lengkap dengan label & deskripsi. */
export const MPR_PLAYER_LEVELS = [
  {
    key: "novice",
    label: "Novice",
    labelId: "Novice",
    initialRating: MPR_INITIAL_RATINGS.novice,
    description:
      "Baru mulai bermain tenis; sedang mempelajari pukulan dasar, servis, dan rally pendek.",
  },
  {
    key: "beginner",
    label: "Beginner",
    labelId: "Beginner",
    initialRating: MPR_INITIAL_RATINGS.beginner,
    description:
      "Sudah bisa rally dan bermain rekreasi; mulai memahami penempatan bola.",
  },
  {
    key: "intermediate",
    label: "Intermediate",
    labelId: "Intermediate",
    initialRating: MPR_INITIAL_RATINGS.intermediate,
    description: "Mampu melakukan rally dengan cukup konsisten.",
  },
  {
    key: "upper-intermediate",
    label: "Upper Intermediate",
    labelId: "Upper Intermediate",
    initialRating: MPR_INITIAL_RATINGS["upper-intermediate"],
    description:
      "Pemain klub menengah dengan pukulan dan strategi dasar yang sudah terlatih.",
  },
  {
    key: "advanced",
    label: "Advanced",
    labelId: "Advanced",
    initialRating: MPR_INITIAL_RATINGS.advanced,
    description:
      "Pemain kompetitif dengan teknik, taktik, dan fisik tingkat turnamen.",
  },
];

/**
 * Lima kategori MPR. Batas memakai interval [minRating, maxRating].
 * Deskripsi ditampilkan apa adanya di UI (Bahasa Indonesia).
 * Rating awal setiap kategori sama dengan minRating-nya. Kategori lama
 * "Low Intermediate" dan "Newbie" sudah tidak ada.
 */
export const MPR_CATEGORIES = [
  {
    key: "novice",
    label: "Novice",
    minRating: 0,
    maxRating: 1999,
    rangeLabel: "0 – 1.999",
    description: "Baru mulai bermain tenis dan sedang mempelajari pukulan dasar.",
  },
  {
    key: "beginner",
    label: "Beginner",
    minRating: 2000,
    maxRating: 2999,
    rangeLabel: "2.000 – 2.999",
    description: "Pemain rekreasi yang rutin bermain di klub.",
  },
  {
    key: "intermediate",
    label: "Intermediate",
    minRating: 3000,
    maxRating: 3499,
    rangeLabel: "3.000 – 3.499",
    description: "Mampu melakukan rally dengan cukup konsisten.",
  },
  {
    key: "upper-intermediate",
    label: "Upper Intermediate",
    minRating: 3500,
    maxRating: 3999,
    rangeLabel: "3.500 – 3.999",
    description: "Pemain klub menengah dengan pukulan dan strategi dasar.",
  },
  {
    key: "advanced",
    label: "Advanced",
    minRating: 4000,
    maxRating: MPR_MAX_RATING,
    rangeLabel: "4.000 – 4.999",
    description: "Pemain kompetitif, universitas, hingga turnamen.",
  },
];

// ---------------------------------------------------------------------------
// Alasan pengecualian pertandingan
// ---------------------------------------------------------------------------

export const MPR_EXCLUSION_REASONS = {
  walkover: "Walkover (WO) tidak memengaruhi MPR.",
  retired: "Pertandingan tidak selesai (retired).",
  cancelled: "Pertandingan dibatalkan.",
  invalid_score: "Skor tidak valid atau tidak lengkap.",
  duplicate: "Hasil sudah pernah dihitung untuk MPR.",
};

// ---------------------------------------------------------------------------
// Fungsi dasar
// ---------------------------------------------------------------------------

function toNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Bulatkan dan jepit sebuah nilai ke skala MPR 0–4999. */
export function mprClampRating(value) {
  const numeric = toNumber(value);
  if (numeric === null) return MPR_MIN_RATING;
  return Math.min(MPR_MAX_RATING, Math.max(MPR_MIN_RATING, Math.round(numeric)));
}

/**
 * Alias baca untuk nilai level lama. Kategori yang sah hanya lima di
 * MPR_INITIAL_RATINGS; "newbie" dan "low-intermediate" bukan kategori lagi dan
 * tidak pernah ditawarkan, tetapi tetap dipetakan agar metadata pendaftaran
 * lama dan akun lama tetap terbaca. Migrasi 00091 menormalkan baris lama.
 * "competitive"/"expert" adalah sisa skala DTR dan dipetakan ke Advanced.
 */
const LEVEL_ALIASES = {
  novice: "novice",
  newbie: "novice",
  beginner: "beginner",
  "low-intermediate": "intermediate",
  low_intermediate: "intermediate",
  "low intermediate": "intermediate",
  intermediate: "intermediate",
  "upper-intermediate": "upper-intermediate",
  upper_intermediate: "upper-intermediate",
  "upper intermediate": "upper-intermediate",
  advanced: "advanced",
  competitive: "advanced",
  expert: "advanced",
};

/** Rating awal untuk sebuah kategori/level pemain. */
export function mprInitialRating(level) {
  const raw = String(level ?? "").trim().toLowerCase();
  const key = LEVEL_ALIASES[raw] ?? raw;
  const value = MPR_INITIAL_RATINGS[key];
  return Number.isFinite(value) ? value : MPR_DEFAULT_INITIAL_RATING;
}

/** Alias kompatibilitas: rating awal untuk sebuah level. */
export function mprStartingRating(level) {
  return mprInitialRating(level);
}

/** Key kategori dari sebuah MPR. */
export function mprCategory(rating) {
  const value = toNumber(rating) ?? MPR_MIN_RATING;
  for (const category of MPR_CATEGORIES) {
    if (value <= category.maxRating) return category.key;
  }
  return MPR_CATEGORIES[MPR_CATEGORIES.length - 1].key;
}

/** Objek kategori lengkap dari sebuah MPR. */
export function mprCategoryOf(rating) {
  const key = mprCategory(rating);
  return MPR_CATEGORIES.find((category) => category.key === key) ?? MPR_CATEGORIES[0];
}

/** Label kategori, mis. "Upper Intermediate". */
export function mprCategoryLabel(rating) {
  return mprCategoryOf(rating).label;
}

/** Deskripsi kategori Bahasa Indonesia untuk tampilan profil/leaderboard. */
export function mprCategoryDescription(rating) {
  return mprCategoryOf(rating).description;
}

/** Format MPR untuk UI Bahasa Indonesia, mis. 3500 → "3.500". */
export function mprFormatRating(value) {
  const numeric = toNumber(value);
  if (numeric === null) return "-";
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(
    Math.round(numeric)
  );
}

/** Peluang menang pemain A berdasarkan rating A dan B. */
export function mprExpectedScore(ratingA, ratingB) {
  const a = toNumber(ratingA) ?? MPR_DEFAULT_INITIAL_RATING;
  const b = toNumber(ratingB) ?? MPR_DEFAULT_INITIAL_RATING;
  return 1 / (1 + Math.pow(10, (b - a) / MPR_DIFF_SCALE));
}

/**
 * Perubahan Elo untuk pemain A.
 * @param {number} ratingA MPR A sebelum laga
 * @param {number} ratingB MPR B sebelum laga
 * @param {0|1|number} scoreA 1 = menang, 0 = kalah
 */
export function mprRatingDelta(ratingA, ratingB, scoreA) {
  const expected = mprExpectedScore(ratingA, ratingB);
  const score = toNumber(scoreA);
  if (score === null) return 0;
  return Math.round(MPR_K_FACTOR * (score - expected));
}

/** Terapkan delta ke rating lalu jepit ke skala 0–4999. */
export function mprApplyDelta(rating, delta) {
  return mprClampRating((toNumber(rating) ?? MPR_DEFAULT_INITIAL_RATING) + (toNumber(delta) ?? 0));
}

/**
 * Validasi sebuah hasil pertandingan untuk MPR. Skor hanya dipakai untuk
 * memastikan hasil tidak seri/tidak valid; besar skor tidak memengaruhi rating.
 */
export function validateMatchForMpr(input) {
  const context = input && typeof input === "object" ? input : {};

  if (context.isCancelled === true) {
    return { counted: false, exclusionReason: "cancelled", isUpset: false };
  }
  if (context.isWalkover === true) {
    return { counted: false, exclusionReason: "walkover", isUpset: false };
  }
  if (context.isRetired === true) {
    return { counted: false, exclusionReason: "retired", isUpset: false };
  }

  const winner = context.winnerSide === 2 ? 2 : context.winnerSide === 1 ? 1 : null;
  if (winner === null) {
    return { counted: false, exclusionReason: "invalid_score", isUpset: false };
  }

  const games1 = toNumber(context.team1Games);
  const games2 = toNumber(context.team2Games);
  if (games1 !== null || games2 !== null) {
    if (
      games1 === null ||
      games2 === null ||
      !Number.isInteger(games1) ||
      !Number.isInteger(games2) ||
      games1 < 0 ||
      games2 < 0 ||
      games1 === games2
    ) {
      return { counted: false, exclusionReason: "invalid_score", isUpset: false };
    }
    const expectedWinner = games1 > games2 ? 1 : 2;
    if (expectedWinner !== winner) {
      return { counted: false, exclusionReason: "invalid_score", isUpset: false };
    }
  }

  return { counted: true, exclusionReason: null, isUpset: false };
}

/** Label Bahasa Indonesia untuk sebuah alasan pengecualian. */
export function mprExclusionLabel(reason) {
  return MPR_EXCLUSION_REASONS[reason] ?? "Tidak dihitung untuk MPR.";
}

// ---------------------------------------------------------------------------
// Perhitungan satu pertandingan
// ---------------------------------------------------------------------------

function normalizePlayers(players) {
  return (Array.isArray(players) ? players : []).map((player) => ({
    userId: String(player?.userId ?? ""),
    rating: mprClampRating(
      toNumber(player?.rating) ?? MPR_DEFAULT_INITIAL_RATING
    ),
  }));
}

function averageRating(players) {
  if (players.length === 0) return null;
  return players.reduce((total, player) => total + player.rating, 0) / players.length;
}

/**
 * Hitung delta Elo satu pertandingan. Pemenang selalu mendapat delta positif
 * dan lawan mendapat delta negatif yang sama (zero-sum sebelum clamp).
 */
function matchDeltas(side1Rating, side2Rating, winnerSide) {
  const expected1 = mprExpectedScore(side1Rating, side2Rating);
  const score1 = winnerSide === 1 ? 1 : 0;
  const delta1 = Math.round(MPR_K_FACTOR * (score1 - expected1));
  return { expected1, delta1, delta2: -delta1 };
}

/**
 * Hitung komponen MPR untuk SATU pertandingan yang hasilnya sudah terkonfirmasi.
 *
 * @param {{
 *   side1: { players: Array<{ userId: string, rating?: number | null }>, games?: number | null },
 *   side2: { players: Array<{ userId: string, rating?: number | null }>, games?: number | null },
 *   winnerSide: 1 | 2,
 *   isWalkover?: boolean,
 *   isRetired?: boolean,
 *   isCancelled?: boolean,
 * }} input
 */
export function calculateMatchRatings(input) {
  const side1Players = normalizePlayers(input?.side1?.players);
  const side2Players = normalizePlayers(input?.side2?.players);

  const rawSide1 = averageRating(side1Players);
  const rawSide2 = averageRating(side2Players);

  const games1 = toNumber(input?.side1?.games);
  const games2 = toNumber(input?.side2?.games);
  const totalGames = games1 !== null && games2 !== null ? games1 + games2 : null;

  const validation = validateMatchForMpr({
    isWalkover: input?.isWalkover === true,
    isRetired: input?.isRetired === true,
    isCancelled: input?.isCancelled === true,
    team1Games: games1,
    team2Games: games2,
    winnerSide: input?.winnerSide === 2 ? 2 : input?.winnerSide === 1 ? 1 : null,
  });

  const side1Rating = rawSide1 === null ? null : Math.round(rawSide1);
  const side2Rating = rawSide2 === null ? null : Math.round(rawSide2);

  let expected1 = null;
  let delta1 = 0;
  let delta2 = 0;
  if (validation.counted && rawSide1 !== null && rawSide2 !== null) {
    const deltas = matchDeltas(rawSide1, rawSide2, input?.winnerSide === 2 ? 2 : 1);
    expected1 = deltas.expected1;
    delta1 = deltas.delta1;
    delta2 = deltas.delta2;
  }

  const buildOutcomes = (players, delta, opponentRating, won) =>
    players.map((player) => ({
      userId: player.userId,
      ratingBefore: player.rating,
      delta: validation.counted ? delta : 0,
      ratingAfter: validation.counted
        ? mprClampRating(player.rating + delta)
        : player.rating,
      opponentRating,
      counted: validation.counted,
      exclusionReason: validation.exclusionReason,
      matchResult: won ? "win" : "loss",
    }));

  return {
    side1Rating,
    side2Rating,
    side1Players,
    side2Players,
    totalGames,
    validation,
    side1: {
      teamRating: side1Rating,
      expected: expected1,
      delta: validation.counted ? delta1 : 0,
    },
    side2: {
      teamRating: side2Rating,
      expected: expected1 === null ? null : 1 - expected1,
      delta: validation.counted ? delta2 : 0,
    },
    outcomes: [
      ...buildOutcomes(side1Players, delta1, side2Rating, input?.winnerSide === 1),
      ...buildOutcomes(side2Players, delta2, side1Rating, input?.winnerSide === 2),
    ],
  };
}

/**
 * Kalkulator satu laga tunggal (dipakai admin & skrip).
 */
export function calculateMprSingles(playerA, playerB, winner = "A") {
  const aRating = mprClampRating(
    toNumber(playerA?.rating) ?? MPR_DEFAULT_INITIAL_RATING
  );
  const bRating = mprClampRating(
    toNumber(playerB?.rating) ?? MPR_DEFAULT_INITIAL_RATING
  );
  const winnerSide = winner === "B" ? 2 : 1;
  const expectedA = mprExpectedScore(aRating, bRating);
  const deltaA = Math.round(
    MPR_K_FACTOR * ((winnerSide === 1 ? 1 : 0) - expectedA)
  );
  const deltaB = -deltaA;

  return {
    winnerSide,
    matchK: MPR_K_FACTOR,
    team1Rating: aRating,
    team2Rating: bRating,
    playerA: {
      userId: String(playerA?.userId ?? "A"),
      oldRating: aRating,
      newRating: mprClampRating(aRating + deltaA),
      delta: deltaA,
      expected: expectedA,
    },
    playerB: {
      userId: String(playerB?.userId ?? "B"),
      oldRating: bRating,
      newRating: mprClampRating(bRating + deltaB),
      delta: deltaB,
      expected: 1 - expectedA,
    },
  };
}

/**
 * Kalkulator laga ganda: rata-rata tim sebelum laga, satu delta Elo, lalu
 * delta yang sama untuk kedua pemain pada tim.
 */
export function calculateMprDoubles(team1, team2, winnerSide = 1) {
  const side1 = normalizePlayers(team1);
  const side2 = normalizePlayers(team2);
  const avg1 = averageRating(side1) ?? MPR_DEFAULT_INITIAL_RATING;
  const avg2 = averageRating(side2) ?? MPR_DEFAULT_INITIAL_RATING;
  const { expected1, delta1, delta2 } = matchDeltas(
    avg1,
    avg2,
    winnerSide === 2 ? 2 : 1
  );

  const toResults = (players, delta, teamRating) =>
    players.map((player) => ({
      userId: player.userId,
      oldRating: player.rating,
      newRating: mprClampRating(player.rating + delta),
      delta,
      teamRating: Math.round(teamRating),
    }));

  return {
    winnerSide: winnerSide === 2 ? 2 : 1,
    matchK: MPR_K_FACTOR,
    team1Avg: Math.round(avg1),
    team2Avg: Math.round(avg2),
    team1Delta: delta1,
    team2Delta: delta2,
    team1Results: toResults(side1, delta1, avg1),
    team2Results: toResults(side2, delta2, avg2),
    expected1,
  };
}

// ---------------------------------------------------------------------------
// Rekalculasi kronologis dari riwayat
// ---------------------------------------------------------------------------

function toTimestamp(value) {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function resultScore(value) {
  if (value === "win" || value === 1 || value === true) return 1;
  if (value === "loss" || value === 0 || value === false) return 0;
  return null;
}

/**
 * Hitung ulang MPR pemain secara kronologis dengan Elo.
 *
 * @param {{
 *   initialRating?: number | null,
 *   matches?: Array<{
 *     matchDate: string | number | Date,
 *     opponentRating: number,
 *     result?: "win" | "loss",
 *     score?: 0 | 1,
 *   }>,
 * }} input pertandingan HARUS berupa laga yang dihitung (counted) saja.
 */
export function recalculatePlayerMpr(input) {
  const context = input && typeof input === "object" ? input : {};
  let rating = mprClampRating(
    toNumber(context.initialRating) ?? MPR_DEFAULT_INITIAL_RATING
  );

  const matches = (Array.isArray(context.matches) ? context.matches : [])
    .map((match) => {
      const playedAt = toTimestamp(match?.matchDate);
      const opponentRating = toNumber(match?.opponentRating);
      const score = resultScore(match?.score ?? match?.result);
      if (playedAt === null || opponentRating === null || score === null) return null;
      return { playedAt, opponentRating: mprClampRating(opponentRating), score };
    })
    .filter((match) => match !== null)
    .sort((a, b) => a.playedAt - b.playedAt);

  let lastDelta = 0;
  for (const match of matches) {
    lastDelta = Math.round(
      MPR_K_FACTOR * (match.score - mprExpectedScore(rating, match.opponentRating))
    );
    rating = mprClampRating(rating + lastDelta);
  }

  return {
    rating,
    validMatches: matches.length,
    lastDelta,
  };
}
