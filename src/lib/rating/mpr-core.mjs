// MPR — MatchPoin Rating v3 (berbasis performa game, terinspirasi pendekatan UTR).
// Skala integer 1.000 – 16.500. Satu sumber kebenaran untuk aplikasi Supabase,
// simulasi admin, dan skrip CLI/backfill.
//
// Prinsip sistem:
//   1. MPR menilai PERSENTASE GAME yang dimenangkan, bukan sekadar menang/kalah.
//      Pemain tetap bisa naik rating meski kalah bila performa game-nya di atas
//      ekspektasi.
//   2. Rating performa satu pertandingan (match performance rating):
//        MPR_laga = MPR_sisi_lawan + (persentase_game − 0.5) × 4000
//      Untuk ganda, MPR sisi = rata-rata MPR kedua pemain.
//   3. MPR pemain BUKAN MPR_laga terakhir, melainkan rata-rata tertimbang dari
//      maksimal 30 pertandingan valid terbaru (12 bulan terakhir), diproses
//      kronologis dari yang terlama, dengan:
//        - bobot recency linear 1.0 (terlama) → 2.0 (terbaru),
//        - bobot keandalan lawan (1.0 bila semua lawan RELIABLE, selain itu 0.5),
//        - jangkar kalibrasi rating awal untuk pemain dengan <3 pertandingan
//          valid (1 laga → bobot jangkar 0.8; 2 laga → 0.4; ≥3 laga → dihapus).
//
// Hanya hasil yang valid & terkonfirmasi yang memengaruhi MPR. Walkover (WO),
// pertandingan retired/dibatalkan, skor tidak valid, laga dengan game terlalu
// sedikit, dan kemenangan pihak berating jauh lebih tinggi (selisih ≥ 2000)
// dikecualikan. Bila pihak berating lebih rendah menang dengan selisih ≥ 2000,
// laga tetap dihitung sebagai upset.

// ---------------------------------------------------------------------------
// Konstanta skala & algoritma
// ---------------------------------------------------------------------------

/** Batas bawah skala MPR (rating tidak pernah di bawah ini). */
export const MPR_MIN_RATING = 1000;
/** Batas atas skala MPR. */
export const MPR_MAX_RATING = 16500;
/** Pengali selisih persentase game → poin MPR. */
export const MPR_DIFF_SCALE = 4000;
/** Alias kompatibilitas UI: rentang poin MPR untuk satu pertandingan seimbang. */
export const MPR_POINT_SWING = MPR_DIFF_SCALE;
/** Jumlah pertandingan valid terbaru yang dipakai menghitung MPR. */
export const MPR_WINDOW_MATCHES = 30;
/** Jendela waktu pertandingan yang dipakai (bulan). */
export const MPR_WINDOW_MONTHS = 12;
/** Bobot recency pertandingan terlama di dalam jendela. */
export const MPR_WEIGHT_OLDEST = 1.0;
/** Bobot recency pertandingan terbaru di dalam jendela. */
export const MPR_WEIGHT_NEWEST = 2.0;
/** Jumlah pertandingan valid minimum agar status RELIABLE (Terpercaya). */
export const MPR_RELIABLE_MATCHES = 3;
/** Alias kompatibilitas: jumlah laga kalibrasi sampai MPR dianggap stabil. */
export const MPR_CALIBRATION_MATCHES = MPR_RELIABLE_MATCHES;
/** Kedua sisi harus mencapai minimal game ini agar laga dihitung. */
export const MPR_MIN_GAMES_VALID = 4;
/** Selisih MPR minimum yang memicu aturan gap besar / upset. */
export const MPR_GAP_EXCLUSION = 2000;
/** Versi algoritma yang disimpan di rating_history.algorithm_version. */
export const MPR_ALGORITHM_VERSION = 3;

// ---------------------------------------------------------------------------
// Rating awal berdasarkan level pemain (jangkar kalibrasi)
// ---------------------------------------------------------------------------

/** Rating awal default bila pemain tidak memilih level. */
export const MPR_DEFAULT_INITIAL_RATING = 3000;
/** Alias kompatibilitas: rating tampilan default pemain baru. */
export const MPR_STARTING_RATING = MPR_DEFAULT_INITIAL_RATING;
export const MPR_DEFAULT_RATING = MPR_DEFAULT_INITIAL_RATING;

/** Rating awal per level pemain yang dipilih saat mendaftar. */
export const MPR_INITIAL_RATINGS = {
  newbie: 1500,
  beginner: 2500,
  intermediate: 3500,
  advanced: 4500,
  competitive: 5500,
  // Level lama (akun yang mendaftar sebelum MPR v3) dipetakan ke Competitive.
  expert: 5500,
};

/** Pilihan level saat registrasi, lengkap dengan label Bahasa Indonesia. */
export const MPR_PLAYER_LEVELS = [
  {
    key: "newbie",
    label: "Newbie",
    labelId: "Baru Mulai",
    initialRating: MPR_INITIAL_RATINGS.newbie,
    description: "Baru mulai bermain tenis; sedang mempelajari pukulan dasar dan servis.",
  },
  {
    key: "beginner",
    label: "Beginner",
    labelId: "Pemula",
    initialRating: MPR_INITIAL_RATINGS.beginner,
    description: "Sudah bisa rally pendek dan bermain santai di klub.",
  },
  {
    key: "intermediate",
    label: "Intermediate",
    labelId: "Menengah",
    initialRating: MPR_INITIAL_RATINGS.intermediate,
    description: "Rally stabil, paham penempatan bola, rutin bermain di klub.",
  },
  {
    key: "advanced",
    label: "Advanced",
    labelId: "Mahir",
    initialRating: MPR_INITIAL_RATINGS.advanced,
    description: "Pukulan kuat dan taktis; sering mengikuti turnamen antar klub.",
  },
  {
    key: "competitive",
    label: "Competitive",
    labelId: "Kompetitif",
    initialRating: MPR_INITIAL_RATINGS.competitive,
    description: "Pemain kompetisi tingkat tinggi (PORDA/PORPROV/PON atau setara).",
  },
];

// ---------------------------------------------------------------------------
// Kategori pemain umum (referensi, bukan klasifikasi baku)
// ---------------------------------------------------------------------------

/**
 * Lima kategori umum MPR. Batas memakai interval [minRating, maxRating].
 * Deskripsi ditampilkan apa adanya di UI (Bahasa Indonesia).
 *
 * Batas internal dibuat bersambung supaya filter rentang tidak tumpang tindih
 * (2.000 hanya masuk Beginner, bukan Novice). Label rentang tetap mengikuti
 * tabel resmi: 1.000–2.000, 2.000–4.000, 4.000–6.000, 6.000–8.000, 8.000–10.000.
 * Kategori Mahir adalah kategori tertinggi, jadi rating di atas 10.000 tetap
 * masuk Mahir sampai kategori baru ditetapkan.
 */
export const MPR_CATEGORIES = [
  {
    key: "novice",
    label: "Pemula Baru (Novice)",
    minRating: 1000,
    maxRating: 1999,
    rangeLabel: "1.000 – 2.000",
    description: "Baru mulai bermain tenis dan sedang mempelajari pukulan dasar.",
  },
  {
    key: "beginner",
    label: "Pemula / Rekreasi (Beginner)",
    minRating: 2000,
    maxRating: 3999,
    rangeLabel: "2.000 – 4.000",
    description: "Pemain rekreasi yang rutin bermain di klub.",
  },
  {
    key: "intermediate",
    label: "Menengah (Intermediate)",
    minRating: 4000,
    maxRating: 5999,
    rangeLabel: "4.000 – 6.000",
    description: "Pemain klub menengah dengan pukulan dan strategi dasar.",
  },
  {
    key: "strong-club",
    label: "Menengah Atas (Strong Club)",
    minRating: 6000,
    maxRating: 7999,
    rangeLabel: "6.000 – 8.000",
    description: "Pemain klub kuat yang rutin bertanding.",
  },
  {
    key: "advanced",
    label: "Mahir (Advanced)",
    minRating: 8000,
    maxRating: 16500,
    rangeLabel: "8.000 – 10.000",
    description: "Pemain kompetitif, universitas, hingga turnamen.",
  },
];

// ---------------------------------------------------------------------------
// Status keandalan rating (reliability)
// ---------------------------------------------------------------------------

/**
 * Status keandalan MPR berdasarkan jumlah pertandingan VALID di jendela
 * penilaian: 0 = Estimasi, 1–2 = Sementara, ≥3 = Terpercaya.
 */
export const MPR_RELIABILITIES = [
  {
    key: "estimated",
    status: "ESTIMATED",
    label: "Estimasi",
    minValidMatches: 0,
    maxValidMatches: 0,
    description: "Belum ada pertandingan valid; MPR masih berdasarkan rating awal.",
  },
  {
    key: "provisional",
    status: "PROVISIONAL",
    label: "Sementara",
    minValidMatches: 1,
    maxValidMatches: 2,
    description: "MPR dihitung dari 1–2 pertandingan valid dan masih dikalibrasi dengan rating awal.",
  },
  {
    key: "reliable",
    status: "RELIABLE",
    label: "Terpercaya",
    minValidMatches: 3,
    maxValidMatches: null,
    description: "MPR dihitung sepenuhnya dari hasil pertandingan valid.",
  },
];

/** Bobot jangkar kalibrasi berdasarkan jumlah pertandingan valid (1 → 0.8, 2 → 0.4, ≥3 → 0). */
export const MPR_ANCHOR_WEIGHTS = { 1: 0.8, 2: 0.4 };

// ---------------------------------------------------------------------------
// Alasan pengecualian pertandingan
// ---------------------------------------------------------------------------

export const MPR_EXCLUSION_REASONS = {
  walkover: "Walkover (WO) tidak memengaruhi MPR.",
  retired: "Pertandingan tidak selesai (retired).",
  cancelled: "Pertandingan dibatalkan.",
  invalid_score: "Skor tidak valid atau tidak lengkap.",
  min_games: `Terlalu sedikit game (salah satu sisi wajib mencapai ${MPR_MIN_GAMES_VALID} game).`,
  rating_gap: `Selisih MPR ≥ ${MPR_GAP_EXCLUSION} dan sisi dengan MPR lebih tinggi menang.`,
};

// ---------------------------------------------------------------------------
// Fungsi dasar
// ---------------------------------------------------------------------------

function toNumber(value) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

/** Bulatkan dan jepit sebuah nilai ke skala MPR 1000–16500. */
export function mprClampRating(value) {
  const numeric = toNumber(value);
  if (numeric === null) return MPR_MIN_RATING;
  return Math.min(MPR_MAX_RATING, Math.max(MPR_MIN_RATING, Math.round(numeric)));
}

/** Rating awal (jangkar kalibrasi) untuk sebuah level pemain. */
export function mprInitialRating(level) {
  const key = String(level ?? "").trim().toLowerCase();
  const value = MPR_INITIAL_RATINGS[key];
  return Number.isFinite(value) ? value : MPR_DEFAULT_INITIAL_RATING;
}

/** Key kategori ("novice" | "beginner" | "intermediate" | "strong-club" | "advanced") dari sebuah MPR. */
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

/** Label kategori, mis. "Intermediate". */
export function mprCategoryLabel(rating) {
  return mprCategoryOf(rating).label;
}

/** Deskripsi kategori Bahasa Indonesia untuk tampilan profil/leaderboard. */
export function mprCategoryDescription(rating) {
  return mprCategoryOf(rating).description;
}

function validMatchCount(value) {
  const numeric = toNumber(value);
  return numeric !== null && numeric > 0 ? Math.floor(numeric) : 0;
}

/** Status keandalan: "ESTIMATED" | "PROVISIONAL" | "RELIABLE". */
export function mprReliability(validMatches) {
  const count = validMatchCount(validMatches);
  if (count <= 0) return "ESTIMATED";
  if (count < MPR_RELIABLE_MATCHES) return "PROVISIONAL";
  return "RELIABLE";
}

/** Alias kompatibilitas: TRUE selama MPR masih dikalibrasi (<3 laga valid). */
export function mprIsCalibrating(validMatches) {
  return validMatchCount(validMatches) < MPR_RELIABLE_MATCHES;
}

/** Alias kompatibilitas: rating awal (jangkar) untuk sebuah level. */
export function mprStartingRating(level) {
  return mprInitialRating(level);
}

/** Alias kompatibilitas: sisa laga kalibrasi sebelum MPR dianggap stabil. */
export function mprCalibrationRemaining(validMatches) {
  return Math.max(0, MPR_RELIABLE_MATCHES - validMatchCount(validMatches));
}

/** Label status keandalan Bahasa Indonesia: "Estimasi" | "Sementara" | "Terpercaya". */
export function mprReliabilityLabel(validMatches) {
  const reliability = mprReliability(validMatches);
  return MPR_RELIABILITIES.find((item) => item.status === reliability)?.label ?? "Estimasi";
}

/** Deskripsi status keandalan Bahasa Indonesia. */
export function mprReliabilityDescription(validMatches) {
  const reliability = mprReliability(validMatches);
  return MPR_RELIABILITIES.find((item) => item.status === reliability)?.description ?? "";
}

/**
 * Bobot keandalan lawan: 1.0 bila SEMUA pemain lawan berstatus RELIABLE,
 * selain itu 0.5. Untuk ganda, kedua pemain lawan diperiksa.
 *
 * @param {Array<number>} opponentValidMatches jumlah pertandingan valid tiap pemain lawan
 */
export function mprOpponentReliabilityWeight(opponentValidMatches) {
  const list = Array.isArray(opponentValidMatches) ? opponentValidMatches : [opponentValidMatches];
  if (list.length === 0) return 0.5;
  const allReliable = list.every(
    (count) => mprReliability(count) === "RELIABLE"
  );
  return allReliable ? 1.0 : 0.5;
}

/** Format MPR untuk UI Bahasa Indonesia, mis. 3500 → "3.500". */
export function mprFormatRating(value) {
  const numeric = toNumber(value);
  if (numeric === null) return "-";
  return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(
    Math.round(numeric)
  );
}

// ---------------------------------------------------------------------------
// Normalisasi game (mendukung multi-set & Super Tiebreak)
// ---------------------------------------------------------------------------

/**
 * Hitung total game tiap sisi dari sebuah hasil pertandingan.
 *
 * Input yang didukung:
 *   - { team1Games, team2Games } / { team1Score, team2Score } → agregat game
 *     (format Race to N yang dipakai aplikasi saat ini).
 *   - { sets: [{ team1, team2, superTiebreak? }, ...] } → multi-set. Set biasa
 *     menyumbang jumlah game apa adanya; Super Tiebreak (mis. 10–8) hanya
 *     menyumbang 1 game untuk pemenangnya, bukan 10.
 *
 * @returns {{ team1Games: number, team2Games: number } | null} null bila skor tidak valid.
 */
export function normalizeMatchGames(input) {
  if (!input || typeof input !== "object") return null;

  if (Array.isArray(input.sets) && input.sets.length > 0) {
    let team1Games = 0;
    let team2Games = 0;
    for (let index = 0; index < input.sets.length; index += 1) {
      const set = input.sets[index];
      if (!set || typeof set !== "object") return null;
      const score1 = toNumber(set.team1);
      const score2 = toNumber(set.team2);
      if (score1 === null || score2 === null) return null;
      if (!Number.isInteger(score1) || !Number.isInteger(score2)) return null;
      if (score1 < 0 || score2 < 0 || score1 === score2) return null;

      const isFinalSet = index === input.sets.length - 1;
      const isSuperTiebreak =
        set.superTiebreak === true ||
        set.isSuperTiebreak === true ||
        // Heuristik tanpa flag: hanya pada set terakhir multi-set, skor ala
        // match tiebreak (pemenang ≥ 10, selisih ≥ 2) dihitung 1 game.
        (isFinalSet && input.sets.length > 1 && Math.max(score1, score2) >= 10 &&
          Math.abs(score1 - score2) >= 2);

      if (isSuperTiebreak) {
        if (score1 > score2) team1Games += 1;
        else team2Games += 1;
      } else {
        team1Games += score1;
        team2Games += score2;
      }
    }
    if (team1Games === team2Games) return null;
    return { team1Games, team2Games };
  }

  const raw1 = toNumber(input.team1Games ?? input.team1Score);
  const raw2 = toNumber(input.team2Games ?? input.team2Score);
  if (raw1 === null || raw2 === null) return null;
  if (!Number.isInteger(raw1) || !Number.isInteger(raw2)) return null;
  if (raw1 < 0 || raw2 < 0) return null;
  // Skor seri tidak bisa dibedakan dari skor tidak lengkap → tidak valid.
  if (raw1 === raw2) return null;
  return { team1Games: raw1, team2Games: raw2 };
}

/** Persentase game sebuah sisi: gamesWon / totalGames. null bila total 0. */
export function gamePercentage(gamesWon, totalGames) {
  const won = toNumber(gamesWon);
  const total = toNumber(totalGames);
  if (won === null || total === null || total <= 0) return null;
  return won / total;
}

// ---------------------------------------------------------------------------
// Rating performa pertandingan
// ---------------------------------------------------------------------------

/**
 * MPR_laga = MPR_sisi_lawan + (persentase_game − 0.5) × 4000, dijepit ke skala.
 * Pemain bisa "menang poin" meski kalah pertandingan bila persentase game-nya
 * lebih baik dari ekspektasi.
 */
export function matchPerformanceRating(opponentSideRating, gamePct) {
  const opponent = toNumber(opponentSideRating);
  const pct = toNumber(gamePct);
  if (opponent === null || pct === null) return null;
  return mprClampRating(opponent + (pct - 0.5) * MPR_DIFF_SCALE);
}

/**
 * Validasi sebuah hasil pertandingan untuk MPR.
 *
 * @param {{
 *   isWalkover?: boolean,
 *   isRetired?: boolean,
 *   isCancelled?: boolean,
 *   team1Games?: number | null,
 *   team2Games?: number | null,
 *   side1Rating?: number | null,
 *   side2Rating?: number | null,
 *   winnerSide?: 1 | 2 | null,
 * }} input
 * @returns {{ counted: boolean, exclusionReason: string | null, isUpset: boolean }}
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

  const games1 = toNumber(context.team1Games);
  const games2 = toNumber(context.team2Games);
  const winner = context.winnerSide === 2 ? 2 : context.winnerSide === 1 ? 1 : null;
  if (
    games1 === null ||
    games2 === null ||
    !Number.isInteger(games1) ||
    !Number.isInteger(games2) ||
    games1 < 0 ||
    games2 < 0 ||
    games1 === games2 ||
    winner === null
  ) {
    return { counted: false, exclusionReason: "invalid_score", isUpset: false };
  }

  // Kedua sisi harus mencapai minimal 4 game; bila tidak, laga diabaikan.
  if (Math.max(games1, games2) < MPR_MIN_GAMES_VALID) {
    return { counted: false, exclusionReason: "min_games", isUpset: false };
  }

  const rating1 = toNumber(context.side1Rating);
  const rating2 = toNumber(context.side2Rating);
  if (rating1 !== null && rating2 !== null) {
    const gap = Math.abs(rating1 - rating2);
    if (gap >= MPR_GAP_EXCLUSION) {
      const higherSideWins =
        (rating1 > rating2 && winner === 1) || (rating2 > rating1 && winner === 2);
      if (higherSideWins) {
        return { counted: false, exclusionReason: "rating_gap", isUpset: false };
      }
      // Sisi berating lebih rendah menang → upset, tetap dihitung.
      return { counted: true, exclusionReason: null, isUpset: true };
    }
  }

  return { counted: true, exclusionReason: null, isUpset: false };
}

/** Label Bahasa Indonesia untuk sebuah alasan pengecualian. */
export function mprExclusionLabel(reason) {
  return MPR_EXCLUSION_REASONS[reason] ?? "Tidak dihitung untuk MPR.";
}

// ---------------------------------------------------------------------------
// Recency weight & rekalculasi MPR pemain
// ---------------------------------------------------------------------------

/**
 * Bobot recency linear 1.0 (terlama) → 2.0 (terbaru) untuk pertandingan ke-`index`
 * (0-based, urut kronologis) dari `count` pertandingan di jendela penilaian.
 * Satu-satunya pertandingan dianggap terbaru (bobot 2.0).
 */
export function recencyWeightFor(index, count) {
  const total = Math.max(0, Math.floor(toNumber(count) ?? 0));
  if (total <= 0) return MPR_WEIGHT_NEWEST;
  if (total === 1) return MPR_WEIGHT_NEWEST;
  const position = Math.min(Math.max(0, index), total - 1);
  return MPR_WEIGHT_OLDEST + (position / (total - 1)) * (MPR_WEIGHT_NEWEST - MPR_WEIGHT_OLDEST);
}

function monthsBefore(date, months) {
  const cutoff = new Date(date.getTime());
  cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
  return cutoff;
}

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

/**
 * Hitung MPR pemain dari riwayat pertandingan validnya.
 *
 * @param {{
 *   initialRating?: number | null,
 *   matches?: Array<{
 *     matchDate: string | number | Date,
 *     performanceRating: number,
 *     opponentWeight?: number | null,
 *   }>,
 *   now?: string | number | Date,
 * }} input pertandingan HARUS berupa laga yang dihitung (counted) saja.
 * @returns {{
 *   rating: number,
 *   validMatches: number,
 *   anchorWeight: number,
 *   weightedAverage: number | null,
 *   reliability: "ESTIMATED" | "PROVISIONAL" | "RELIABLE",
 * }}
 */
export function recalculatePlayerMpr(input) {
  const context = input && typeof input === "object" ? input : {};
  const initialRating = mprClampRating(
    toNumber(context.initialRating) ?? MPR_DEFAULT_INITIAL_RATING
  );
  const now = toTimestamp(context.now ?? Date.now()) ?? Date.now();
  const cutoff = monthsBefore(new Date(now), MPR_WINDOW_MONTHS).getTime();

  const matches = (Array.isArray(context.matches) ? context.matches : [])
    .map((match) => {
      const playedAt = toTimestamp(match?.matchDate);
      const performance = toNumber(match?.performanceRating);
      if (playedAt === null || performance === null) return null;
      const weight = toNumber(match?.opponentWeight);
      return {
        playedAt,
        performanceRating: mprClampRating(performance),
        opponentWeight: weight === null || weight <= 0 ? 1.0 : weight,
      };
    })
    .filter((match) => match !== null && match.playedAt >= cutoff);

  // Kronologis: terlama → terbaru. Lalu ambil maksimal 30 pertandingan terbaru.
  matches.sort((a, b) => a.playedAt - b.playedAt);
  const window = matches.slice(Math.max(0, matches.length - MPR_WINDOW_MATCHES));

  const validMatches = window.length;
  const anchorWeight =
    validMatches >= MPR_RELIABLE_MATCHES
      ? 0
      : (MPR_ANCHOR_WEIGHTS[validMatches] ?? 1);

  if (validMatches === 0) {
    return {
      rating: initialRating,
      validMatches: 0,
      anchorWeight: 1,
      weightedAverage: null,
      reliability: mprReliability(0),
    };
  }

  let weightSum = 0;
  let weightedSum = 0;
  window.forEach((match, index) => {
    const weight = recencyWeightFor(index, validMatches) * match.opponentWeight;
    weightSum += weight;
    weightedSum += weight * match.performanceRating;
  });
  const weightedAverage = weightSum > 0 ? weightedSum / weightSum : initialRating;

  const rating = mprClampRating(
    anchorWeight * initialRating + (1 - anchorWeight) * weightedAverage
  );

  return {
    rating,
    validMatches,
    anchorWeight,
    weightedAverage: Math.round(weightedAverage * 100) / 100,
    reliability: mprReliability(validMatches),
  };
}

// ---------------------------------------------------------------------------
// Perhitungan satu pertandingan (dipakai service saat hasil dikonfirmasi)
// ---------------------------------------------------------------------------

/**
 * Hitung seluruh komponen MPR untuk SATU pertandingan yang hasilnya sudah
 * terkonfirmasi: rating sisi, persentase game, validasi, rating performa, dan
 * bobot keandalan lawan. Kedua pemain pada satu tim ganda menerima rating
 * performa yang sama; MPR individu mereka dihitung terpisah oleh
 * recalculatePlayerMpr (riwayat tidak pernah digabung).
 *
 * @param {{
 *   side1: { players: Array<{ userId: string, rating?: number | null, validMatches?: number | null }>, games?: number | null },
 *   side2: { players: Array<{ userId: string, rating?: number | null, validMatches?: number | null }>, games?: number | null },
 *   winnerSide: 1 | 2,
 *   isWalkover?: boolean,
 *   isRetired?: boolean,
 *   isCancelled?: boolean,
 * }} input
 */
export function calculateMatchRatings(input) {
  const sidePlayers = (side) =>
    (side && Array.isArray(side.players) ? side.players : []).map((player) => ({
      userId: String(player?.userId ?? ""),
      rating: mprClampRating(toNumber(player?.rating) ?? MPR_DEFAULT_INITIAL_RATING),
      validMatches: validMatchCount(player?.validMatches),
    }));

  const side1Players = sidePlayers(input?.side1);
  const side2Players = sidePlayers(input?.side2);

  const average = (players) =>
    players.length === 0
      ? null
      : players.reduce((total, player) => total + player.rating, 0) / players.length;

  const side1Rating = average(side1Players);
  const side2Rating = average(side2Players);

  const games1 = toNumber(input?.side1?.games);
  const games2 = toNumber(input?.side2?.games);
  const totalGames = games1 !== null && games2 !== null ? games1 + games2 : null;

  const validation = validateMatchForMpr({
    isWalkover: input?.isWalkover === true,
    isRetired: input?.isRetired === true,
    isCancelled: input?.isCancelled === true,
    team1Games: games1,
    team2Games: games2,
    side1Rating,
    side2Rating,
    winnerSide: input?.winnerSide === 2 ? 2 : input?.winnerSide === 1 ? 1 : null,
  });

  const pct1 = games1 !== null && totalGames ? gamePercentage(games1, totalGames) : null;
  const pct2 = games2 !== null && totalGames ? gamePercentage(games2, totalGames) : null;

  const opponentWeightFor = (opponents) =>
    mprOpponentReliabilityWeight(opponents.map((player) => player.validMatches));

  const buildSide = (ownGames, ownPct, opponents, sideRatingOfOpponents) => ({
    gamePercentage: ownPct,
    gamesWon: ownGames,
    opponentRating:
      sideRatingOfOpponents === null ? null : Math.round(sideRatingOfOpponents),
    opponentWeight: validation.counted ? opponentWeightFor(opponents) : null,
    performanceRating:
      validation.counted && ownPct !== null && sideRatingOfOpponents !== null
        ? matchPerformanceRating(sideRatingOfOpponents, ownPct)
        : null,
  });

  return {
    side1Rating: side1Rating === null ? null : Math.round(side1Rating),
    side2Rating: side2Rating === null ? null : Math.round(side2Rating),
    side1Players,
    side2Players,
    totalGames,
    validation,
    side1: buildSide(games1, pct1, side2Players, side2Rating),
    side2: buildSide(games2, pct2, side1Players, side1Rating),
  };
}

/**
 * Alias kompatibilitas untuk kalkulator admin: menghitung rating performa satu
 * laga tunggal dengan skor contoh 6–4. Untuk pertandingan sungguhan, service
 * memakai skor asli lewat calculateMatchRatings.
 */
export function calculateMprSingles(playerA, playerB, winner = "A") {
  const aRating = mprClampRating(playerA?.rating);
  const bRating = mprClampRating(playerB?.rating);
  const winnerSide = winner === "B" ? 2 : 1;
  const games1 = winnerSide === 1 ? 6 : 4;
  const games2 = winnerSide === 2 ? 6 : 4;

  const calc = calculateMatchRatings({
    side1: {
      players: [
        {
          userId: String(playerA?.userId ?? "A"),
          rating: aRating,
          validMatches: playerA?.matchesPlayed ?? 0,
        },
      ],
      games: games1,
    },
    side2: {
      players: [
        {
          userId: String(playerB?.userId ?? "B"),
          rating: bRating,
          validMatches: playerB?.matchesPlayed ?? 0,
        },
      ],
      games: games2,
    },
    winnerSide,
  });

  const expectedA = 1 / (1 + Math.pow(10, (bRating - aRating) / MPR_DIFF_SCALE));
  const toResult = (side, oldRating, expected, userId) => {
    const newRating = side.performanceRating ?? oldRating;
    return {
      userId,
      oldRating,
      newRating,
      delta: newRating - oldRating,
      expected,
    };
  };

  return {
    playerA: toResult(calc.side1, aRating, expectedA, String(playerA?.userId ?? "A")),
    playerB: toResult(calc.side2, bRating, 1 - expectedA, String(playerB?.userId ?? "B")),
    winnerSide,
  };
}
