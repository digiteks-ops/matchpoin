"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PlayerName } from "@/components/players/player-name";
import { formatPlayerName } from "@/lib/players/player-name-core.mjs";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { filledSlotIds, selectablePlayers } from "@/lib/matches/lineup-core.mjs";
import {
  canEditScore,
  canTypeScore,
  isScoreLocked,
  scoreButtonLabel,
} from "@/lib/matches/score-edit-core.mjs";
import {
  VALID_CATEGORIES,
  type MatchCategory,
} from "@/lib/matches/constants";
import {
  appendRounds,
  assignPlayerInRound,
  flattenRounds,
  generateSchedule,
  limitRoundsToMatchCount,
  matchesPerRound,
  maxMatchesForRoster,
  playCountSummary,
  playersPerMatch,
  regenerateAfterSwap,
  suggestMatchCategory,
} from "@/lib/matches/mexicano-core.mjs";
import { cn } from "@/lib/utils";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Loader2,
  Minus,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from "lucide-react";

type MexicanoMode = "doubles" | "singles";

export interface MexicanoCandidate {
  userId: string;
  name: string;
  cityName?: string;
  currentRating?: number | null;
  gender?: string | null;
}

interface MexicanoSchedulerProps {
  candidates: MexicanoCandidate[];
  hostId: string;
  /** Aktifkan mode pasangan tetap dari tautan "Buat Daftar Mexicano". */
  initialFixedPartnerMode?: boolean;
}

interface PartnerLock {
  a: string;
  b: string;
}

interface SelectedPlayer {
  id: string;
  name: string;
  rating?: number | null;
  gender?: string | null;
}

interface CoreMatch {
  id: string;
  teamA: string[];
  teamB: string[];
}

interface MexicanoRound {
  index: number;
  matches: CoreMatch[];
  resting: string[];
}

interface FlatMatch extends CoreMatch {
  roundIndex: number;
}

interface ScheduleMeta {
  signature: string;
  mode: MexicanoMode;
  count: number;
}

interface PlayCountSummary {
  min: number;
  max: number;
  spread: number;
  counts: Map<string, number>;
}

interface MatchScoreDraft {
  teams: string;
  scoreA: string;
  scoreB: string;
  status: "idle" | "saving" | "saved" | "editing";
  savedMatchId: string | null;
  error: string | null;
}

const STORAGE_KEY = "matchpoin.mexicano.v2";
const STARTING_MATCHES = 6;
const RACE_TO = 6;

const MODE_OPTIONS: { value: MexicanoMode; label: string; hint: string }[] = [
  { value: "doubles", label: "Ganda 2 vs 2", hint: "4 pemain per pertandingan" },
  { value: "singles", label: "Tunggal 1 vs 1", hint: "2 pemain per pertandingan" },
];

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `mx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function rosterSignature(players: SelectedPlayer[]): string {
  return players.map((player) => player.id).join(",");
}

function teamsKey(match: CoreMatch): string {
  return `${match.teamA.join("|")}::${match.teamB.join("|")}`;
}

function emptyScoreDraft(match: CoreMatch): MatchScoreDraft {
  return {
    teams: teamsKey(match),
    scoreA: "",
    scoreB: "",
    status: "idle",
    savedMatchId: null,
    error: null,
  };
}

function todayValue(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function defaultCategory(mode: MexicanoMode): MatchCategory {
  return mode === "singles" ? "mens_singles" : "mens_doubles";
}

function suggestedCategory(
  mode: MexicanoMode,
  players: SelectedPlayer[]
): MatchCategory | null {
  return suggestMatchCategory(mode, players) as MatchCategory | null;
}

function restoreScoreDrafts(value: unknown): Record<string, MatchScoreDraft> {
  if (!value || typeof value !== "object") return {};
  const restored: Record<string, MatchScoreDraft> = {};
  for (const [matchId, draft] of Object.entries(
    value as Record<string, MatchScoreDraft>
  )) {
    if (!draft || typeof draft !== "object") continue;
    restored[matchId] =
      draft.status === "saving"
        ? { ...draft, status: "idle" }
        : draft.status === "editing"
        ? { ...draft, status: "saved" }
        : draft;
  }
  return restored;
}

export function MexicanoScheduler({
  candidates,
  hostId,
  initialFixedPartnerMode = false,
}: MexicanoSchedulerProps) {
  const [players, setPlayers] = useState<SelectedPlayer[]>([]);
  const [mode, setMode] = useState<MexicanoMode>("doubles");
  const [matchCount, setMatchCount] = useState(STARTING_MATCHES);
  // Teks kolom "Jumlah Match" dipisah dari angka jadwal supaya host bisa
  // mengosongkan kolom dulu saat mengganti angkanya. Angka baru baru dipakai
  // setelah Enter atau saat kolom ditinggalkan.
  const [matchCountText, setMatchCountText] = useState(String(STARTING_MATCHES));
  const [rounds, setRounds] = useState<MexicanoRound[]>([]);
  const [seedOrder, setSeedOrder] = useState<string[]>([]);
  const [meta, setMeta] = useState<ScheduleMeta | null>(null);
  const [scores, setScores] = useState<Record<string, MatchScoreDraft>>({});
  const [scoreCategory, setScoreCategory] = useState<MatchCategory>("mens_doubles");
  const [hasSavedScore, setHasSavedScore] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);
  const [fixedPartnerMode, setFixedPartnerMode] = useState(initialFixedPartnerMode);
  const [partnerLocks, setPartnerLocks] = useState<PartnerLock[]>([]);
  const [lockA, setLockA] = useState("");
  const [lockB, setLockB] = useState("");

  const selectedIds = useMemo(() => new Set(players.map((player) => player.id)), [players]);
  const nameById = useMemo(
    () =>
      new Map(
        players.map((player) => [
          player.id,
          formatPlayerName(player.name, player.rating ?? null),
        ])
      ),
    [players]
  );

  const filteredCandidates = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return candidates
      .filter((candidate) => !selectedIds.has(candidate.userId))
      .filter((candidate) =>
        needle ? candidate.name.toLowerCase().includes(needle) : true
      )
      .slice(0, 20);
  }, [candidates, selectedIds, query]);

  const minPlayers = playersPerMatch(mode);
  const canGenerate = players.length >= minPlayers;
  const restCount = canGenerate ? players.length % minPlayers : 0;
  const maxMatches = maxMatchesForRoster(players, mode);

  const lockPairs = useMemo(
    () => partnerLocks.map((lock) => [lock.a, lock.b] as [string, string]),
    [partnerLocks]
  );
  const lockedIds = useMemo(
    () => new Set(partnerLocks.flatMap((lock) => [lock.a, lock.b])),
    [partnerLocks]
  );
  // Pasangan hanya berlaku untuk ganda; mode tunggal tidak punya partner.
  const locksActive = fixedPartnerMode && mode === "doubles" && partnerLocks.length > 0;

  const flatMatches = useMemo(
    () => flattenRounds(rounds) as FlatMatch[],
    [rounds]
  );
  const summary = useMemo(
    () =>
      rounds.length > 0
        ? (playCountSummary(rounds, players) as PlayCountSummary)
        : null,
    [rounds, players]
  );

  // Rounds whose scores already reached the server. A manual swap rebuilds the
  // edited round and every later round, so it is only safe while none of those
  // rounds has a saved score.
  const savedRoundIndexes = useMemo(() => {
    const indexes = new Set<number>();
    for (const match of flatMatches) {
      const draft = scores[match.id];
      if (draft && draft.teams === teamsKey(match) && isScoreLocked(draft.status)) {
        indexes.add(match.roundIndex);
      }
    }
    return indexes;
  }, [flatMatches, scores]);
  const hasAnySavedScore = savedRoundIndexes.size > 0;
  const scheduleLocked = hasAnySavedScore;

  // Hanya match yang sudah tersimpan yang membekukan pemainnya. Pemain pada
  // match tersebut tidak boleh dipindah agar skor yang sudah dikirim tetap sah.
  const savedMatchIds = useMemo(() => {
    const ids = new Set<string>();
    for (const match of flatMatches) {
      const draft = scores[match.id];
      if (draft && draft.teams === teamsKey(match) && isScoreLocked(draft.status)) {
        ids.add(match.id);
      }
    }
    return ids;
  }, [flatMatches, scores]);

  // Batas aman saat jumlah match dikurangi setelah ada hasil tersimpan:
  // match tersimpan terakhir beserta semua match sebelumnya harus dipertahankan.
  const savedMatchFloor = useMemo(() => {
    let floor = 1;
    flatMatches.forEach((match, index) => {
      if (savedMatchIds.has(match.id)) floor = index + 1;
    });
    return floor;
  }, [flatMatches, savedMatchIds]);

  const categoryLocked = hasAnySavedScore || hasSavedScore;

  const ratingById = useMemo(() => {
    const map = new Map<string, number>();
    for (const player of players) {
      if (typeof player.rating === "number" && Number.isFinite(player.rating)) {
        map.set(player.id, player.rating);
      }
    }
    return map;
  }, [players]);

  const ratingComparison = (match: CoreMatch) => {
    const ids = [...match.teamA, ...match.teamB];
    if (ids.length === 0 || ids.some((id) => !ratingById.has(id))) return null;
    const total = (team: string[]) =>
      team.reduce((sum, id) => sum + (ratingById.get(id) ?? 0), 0);
    const teamA = total(match.teamA);
    const teamB = total(match.teamB);
    const gap = Math.abs(teamA - teamB);
    // Ratings are MPR points, so "balanced" is relative to the team totals.
    const tolerance = Math.max(1, (teamA + teamB) * 0.02);
    return { teamA, teamB, gap, balanced: gap <= tolerance };
  };

  const guardScheduleLocked = () => {
    setNotice(null);
    setError(
      "Skor sudah tersimpan. Jumlah match, mode, dan urutan pemain dikunci agar hasil tidak berubah. Anda tetap bisa menambah pemain pengganti dan menukar pemain pada match yang belum disimpan."
    );
  };

  useEffect(() => {
    if (!canGenerate || maxMatches <= 0) return;
    if (matchCount > maxMatches) setMatchCount(maxMatches);
  }, [canGenerate, maxMatches, matchCount]);

  // Kolom jumlah match selalu mengikuti angka jadwal terbaru, kecuali saat host
  // sedang mengetik (mis. menghapus isi kolom untuk mengganti angkanya).
  useEffect(() => {
    setMatchCountText(String(matchCount));
  }, [matchCount]);

  // Kategori skor diturunkan otomatis dari mode dan susunan pemain, karena
  // rating Mexicano dihitung per individu. Host tidak perlu memilih manual.
  useEffect(() => {
    if (categoryLocked) return;
    setScoreCategory(suggestedCategory(mode, players) ?? defaultCategory(mode));
  }, [categoryLocked, mode, players]);

  useEffect(() => {
    let restoredSessionId = createSessionId();
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          players?: SelectedPlayer[];
          mode?: MexicanoMode;
          matchCount?: number;
          rounds?: MexicanoRound[];
          seedOrder?: string[];
          meta?: ScheduleMeta | null;
          scores?: Record<string, MatchScoreDraft>;
          scoreCategory?: MatchCategory;
          hasSavedScore?: boolean;
          sessionId?: string;
          fixedPartnerMode?: boolean;
          partnerLocks?: PartnerLock[];
        };
        if (typeof parsed.sessionId === "string" && parsed.sessionId) {
          restoredSessionId = parsed.sessionId;
        }
        if (typeof parsed.fixedPartnerMode === "boolean") {
          setFixedPartnerMode(parsed.fixedPartnerMode);
        }

        if (Array.isArray(parsed.players) && parsed.players.length > 0) {
          const byId = new Map(candidates.map((candidate) => [candidate.userId, candidate]));
          const restoredPlayers: SelectedPlayer[] = [];
          for (const player of parsed.players) {
            if (!player || typeof player.id !== "string") continue;
            const candidate = byId.get(player.id);
            if (!candidate) continue;
            restoredPlayers.push({
              id: candidate.userId,
              name: candidate.name,
              rating: candidate.currentRating ?? null,
              gender: candidate.gender ?? null,
            });
          }
          setPlayers(restoredPlayers);

          // Locks must point at players that still exist; stale or conflicting
          // entries are dropped instead of corrupting the rebuilt schedule.
          if (Array.isArray(parsed.partnerLocks)) {
            const ids = new Set(restoredPlayers.map((player) => player.id));
            const used = new Set<string>();
            const nextLocks: PartnerLock[] = [];
            for (const lock of parsed.partnerLocks) {
              if (!lock || typeof lock.a !== "string" || typeof lock.b !== "string") continue;
              if (!ids.has(lock.a) || !ids.has(lock.b)) continue;
              if (used.has(lock.a) || used.has(lock.b)) continue;
              used.add(lock.a);
              used.add(lock.b);
              nextLocks.push({ a: lock.a, b: lock.b });
            }
            setPartnerLocks(nextLocks);
          }

          const restoredMode: MexicanoMode = parsed.mode === "singles" ? "singles" : "doubles";
          setMode(restoredMode);
          setScoreCategory(
            typeof parsed.scoreCategory === "string" &&
              VALID_CATEGORIES.includes(parsed.scoreCategory) &&
              (restoredMode === "singles"
                ? parsed.scoreCategory.includes("singles")
                : parsed.scoreCategory.includes("doubles"))
              ? parsed.scoreCategory
              : defaultCategory(restoredMode)
          );

          const signature = rosterSignature(restoredPlayers);
          const restoredMax = maxMatchesForRoster(restoredPlayers, restoredMode);
          const scheduleStillValid =
            parsed.meta &&
            parsed.meta.signature === signature &&
            parsed.meta.mode === restoredMode &&
            parsed.meta.count >= 1 &&
            parsed.meta.count <= restoredMax &&
            Array.isArray(parsed.rounds);

          if (scheduleStillValid) {
            const restoredScores = restoreScoreDrafts(parsed.scores);
            setRounds(parsed.rounds as MexicanoRound[]);
            setSeedOrder(Array.isArray(parsed.seedOrder) ? parsed.seedOrder : []);
            setMeta(parsed.meta as ScheduleMeta);
            setMatchCount((parsed.meta as ScheduleMeta).count);
            setScores(restoredScores);
            setHasSavedScore(
              typeof parsed.hasSavedScore === "boolean"
                ? parsed.hasSavedScore
                : Object.values(restoredScores).some((draft) =>
                    isScoreLocked(draft.status)
                  )
            );
          }
        }

        if (
          !parsed.meta &&
          typeof parsed.matchCount === "number" &&
          Number.isFinite(parsed.matchCount) &&
          parsed.matchCount >= 1
        ) {
          setMatchCount(Math.floor(parsed.matchCount));
        }
      }
    } catch {
      // Corrupt local cache should never block the host from starting over.
    }
    setSessionId(restoredSessionId);
    setRestored(true);
  }, [candidates]);

  useEffect(() => {
    if (!restored) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          players,
          mode,
          matchCount,
          rounds,
          seedOrder,
          meta,
          scores,
          scoreCategory,
          hasSavedScore,
          sessionId,
          fixedPartnerMode,
          partnerLocks,
        })
      );
    } catch {
      // Ignore quota / private-mode failures.
    }
  }, [
    restored,
    players,
    mode,
    matchCount,
    rounds,
    seedOrder,
    meta,
    scores,
    scoreCategory,
    hasSavedScore,
    sessionId,
    fixedPartnerMode,
    partnerLocks,
  ]);

  const pruneScores = (nextRounds: MexicanoRound[]) => {
    const valid = new Set(
      (flattenRounds(nextRounds) as FlatMatch[]).map(
        (match) => `${match.id}::${teamsKey(match)}`
      )
    );
    setScores((current) => {
      const next: Record<string, MatchScoreDraft> = {};
      for (const [matchId, draft] of Object.entries(current)) {
        if (valid.has(`${matchId}::${draft.teams}`)) next[matchId] = draft;
      }
      return next;
    });
  };

  const applySchedule = (
    nextRoster: SelectedPlayer[],
    nextMode: MexicanoMode,
    count: number,
    message: string,
    options?: { seedOrder?: string[]; partnerLocks?: PartnerLock[]; fixedPartnerMode?: boolean }
  ) => {
    if (nextRoster.length < playersPerMatch(nextMode)) {
      setRounds([]);
      setSeedOrder([]);
      setMeta(null);
      setScores({});
      setError(
        `Minimal ${playersPerMatch(nextMode)} pemain dibutuhkan untuk mode ${
          nextMode === "singles" ? "tunggal" : "ganda"
        }.`
      );
      setNotice(null);
      return;
    }

    const perRound = matchesPerRound(nextRoster, nextMode);
    const max = maxMatchesForRoster(nextRoster, nextMode);
    if (perRound <= 0 || max <= 0) {
      setError("Pilih pemain terlebih dahulu untuk membuat jadwal.");
      setNotice(null);
      return;
    }

    const safeCount = Math.min(max, Math.max(1, Math.floor(count) || 1));
    const corePlayers = nextRoster.map((player) => ({
      id: player.id,
      name: player.name,
      rating: player.rating ?? null,
    }));
    const seed = options?.seedOrder ?? nextRoster.map((player) => player.id);
    const locks = options?.partnerLocks ?? partnerLocks;
    const useFixedPartners = options?.fixedPartnerMode ?? fixedPartnerMode;
    const limited = generateSchedule({
      players: corePlayers,
      mode: nextMode,
      seedOrder: seed,
      matchCount: safeCount,
      // Pasangan tetap hanya berlaku untuk ganda; mode tunggal mengabaikannya.
      partnerLocks:
        useFixedPartners && nextMode === "doubles"
          ? locks.map((lock) => [lock.a, lock.b])
          : [],
    }) as MexicanoRound[];

    setRounds(limited);
    setMatchCount(safeCount);
    setSeedOrder(seed);
    setMeta({
      signature: rosterSignature(nextRoster),
      mode: nextMode,
      count: safeCount,
    });
    pruneScores(limited);
    setError(null);
    setNotice(message);
  };

  const syncAfterRosterChange = (
    nextPlayers: SelectedPlayer[],
    nextLocks: PartnerLock[] = partnerLocks
  ) => {
    if (!meta) return;
    if (
      rosterSignature(nextPlayers) === meta.signature &&
      nextPlayers.length >= playersPerMatch(meta.mode)
    ) {
      return;
    }
    applySchedule(
      nextPlayers,
      meta.mode,
      meta.count,
      "Daftar pemain berubah, jadwal dibuat ulang.",
      { partnerLocks: nextLocks }
    );
  };

  const addPlayer = (candidate: MexicanoCandidate) => {
    if (selectedIds.has(candidate.userId)) return;
    const next = [
      ...players,
      {
        id: candidate.userId,
        name: candidate.name,
        rating: candidate.currentRating ?? null,
        gender: candidate.gender ?? null,
      },
    ];

    if (scheduleLocked) {
      // Setelah ada skor tersimpan, pemain pengganti tetap boleh ditambahkan
      // tanpa membuat ulang jadwal agar match yang sudah dikunci tidak berubah.
      setPlayers(next);
      setQuery("");
      setMeta((current) =>
        current ? { ...current, signature: rosterSignature(next) } : current
      );
      setError(null);
      setNotice(
        "Pemain pengganti ditambahkan. Pilih namanya pada match yang belum disimpan untuk menggantikan pemain yang sudah pulang."
      );
      return;
    }

    setPlayers(next);
    setQuery("");
    syncAfterRosterChange(next);
  };

  const removePlayer = (id: string) => {
    if (scheduleLocked) {
      guardScheduleLocked();
      return;
    }
    const next = players.filter((player) => player.id !== id);
    // Pasangan yang kehilangan salah satu anggotanya tidak lagi valid.
    const nextLocks = partnerLocks.filter((lock) => lock.a !== id && lock.b !== id);
    if (nextLocks.length !== partnerLocks.length) {
      setPartnerLocks(nextLocks);
      setLockA((current) => (current === id ? "" : current));
      setLockB((current) => (current === id ? "" : current));
    }
    setPlayers(next);
    syncAfterRosterChange(next, nextLocks);
  };

  const movePlayer = (index: number, direction: -1 | 1) => {
    if (scheduleLocked) {
      guardScheduleLocked();
      return;
    }
    const target = index + direction;
    if (target < 0 || target >= players.length) return;
    const next = [...players];
    [next[index], next[target]] = [next[target], next[index]];
    setPlayers(next);
    syncAfterRosterChange(next);
  };

  const changeMode = (nextMode: MexicanoMode) => {
    if (scheduleLocked) {
      guardScheduleLocked();
      return;
    }
    setMode(nextMode);
    setScoreCategory(defaultCategory(nextMode));
    if (meta) {
      applySchedule(players, nextMode, matchCount, "Mode diganti, jadwal dibuat ulang.");
    }
  };

  /**
   * Terapkan jumlah match baru ke jadwal.
   *
   * Mengembalikan jumlah match yang benar-benar dipakai supaya kolom input bisa
   * kembali ke angka jadwal saat ketikan host ditolak (di atas batas, atau di
   * bawah hasil yang sudah tersimpan).
   */
  const changeMatchCount = (value: number): number => {
    const max = Math.max(1, maxMatchesForRoster(players, mode));
    const target = Math.min(max, Math.max(1, Math.floor(value) || 1));
    const current = flatMatches.length;

    // Setelah ada skor tersimpan, jumlah match tetap boleh diubah:
    // menambah disambung di belakang, mengurangi hanya match ujung yang belum
    // tersimpan. Match yang sudah dikirim tidak pernah dibangun ulang.
    if (scheduleLocked) {
      if (target === current) {
        setMatchCount(current);
        return current;
      }
      if (target > current) {
        const next = appendRounds({
          rounds,
          players,
          mode: meta?.mode ?? mode,
          seedOrder,
          count: target - current,
          partnerLocks: locksActive ? lockPairs : [],
        });
        if (next === rounds) {
          setMatchCount(current);
          setError("Tidak dapat menambah match. Periksa jumlah pemain terkonfirmasi.");
          setNotice(null);
          return current;
        }
        const added = flattenRounds(next).length;
        setRounds(next);
        setMatchCount(added);
        if (meta) setMeta({ ...meta, count: added });
        setError(null);
        setNotice(
          `${added - current} match ditambahkan. Match yang sudah tersimpan tidak berubah.`
        );
        return added;
      }
      if (target < savedMatchFloor) {
        setMatchCount(current);
        setError(
          `Minimal ${savedMatchFloor} match karena ada hasil yang sudah tersimpan.`
        );
        setNotice(null);
        return current;
      }
      const keep = new Set(flatMatches.slice(0, target).map((match) => match.id));
      const nextRounds = rounds
        .map((round) => ({
          ...round,
          matches: round.matches.filter((match) => keep.has(match.id)),
        }))
        .filter((round) => round.matches.length > 0);
      setRounds(nextRounds);
      setMatchCount(target);
      if (meta) setMeta({ ...meta, count: target });
      setScores((currentScores) => {
        const nextScores = { ...currentScores };
        for (const match of flatMatches.slice(target)) delete nextScores[match.id];
        return nextScores;
      });
      setError(null);
      setNotice(`Jumlah match diubah menjadi ${target}.`);
      return target;
    }

    setMatchCount(target);
    if (meta) {
      applySchedule(
        players,
        meta.mode,
        target,
        `Jumlah match diubah menjadi ${target}.`,
        { seedOrder }
      );
    }
    return target;
  };

  /**
   * Simpan isi kolom jumlah match setelah host selesai mengetik.
   *
   * Kolom boleh dikosongkan sementara supaya host bisa menghapus angka lama
   * lebih dulu. Nilai kosong, nol, atau bukan angka mengembalikan kolom ke
   * jumlah match yang sedang dipakai — jadwal tidak dipaksa menjadi 1 match.
   */
  const commitMatchCount = () => {
    const parsed = Math.floor(Number(matchCountText));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setMatchCountText(String(matchCount));
      return;
    }
    setMatchCountText(String(changeMatchCount(parsed)));
  };

  const generate = () => {
    if (scheduleLocked) {
      guardScheduleLocked();
      return;
    }
    if (!canGenerate) return;
    applySchedule(
      players,
      mode,
      matchCount,
      flatMatches.length > 0
        ? "Jadwal dibuat ulang."
        : `Jadwal ${matchCount} match berhasil dibuat.`
    );
  };

  const addMatch = () => {
    if (!meta) return;
    const max = maxMatchesForRoster(players, meta.mode);
    const total = flatMatches.length;
    if (total >= max) {
      setError(`Maksimal ${max} match untuk ${players.length} pemain.`);
      setNotice(null);
      return;
    }

    // Setelah ada skor tersimpan, jadwal tidak boleh dibangun ulang karena akan
    // menghapus match yang sudah dikirim ke server. Match baru cukup disambung
    // di belakang dengan rotasi pemain yang paling sedikit bermain.
    if (scheduleLocked) {
      const next = appendRounds({
        rounds,
        players,
        mode: meta.mode,
        seedOrder,
        count: 1,
        partnerLocks: locksActive ? lockPairs : [],
      });
      if (next === rounds) {
        setError("Tidak dapat menambah match. Periksa jumlah pemain terkonfirmasi.");
        setNotice(null);
        return;
      }
      const added = flattenRounds(next).length;
      setRounds(next);
      setMatchCount(added);
      setMeta({ ...meta, count: added });
      setError(null);
      setNotice(
        `Match ${added} ditambahkan. Match yang sudah tersimpan tidak berubah.`
      );
      return;
    }

    const count = total + 1;
    applySchedule(players, meta.mode, count, `Match ${count} ditambahkan.`, {
      seedOrder,
    });
  };

  const resetSession = () => {
    if (typeof window !== "undefined") {
      const ok = window.confirm(
        "Mulai sesi baru? Jadwal dan draft skor di layar ini akan dihapus. Skor yang sudah dikirim ke server tetap tersimpan."
      );
      if (!ok) return;
    }
    setPlayers([]);
    setRounds([]);
    setSeedOrder([]);
    setMeta(null);
    setScores({});
    setHasSavedScore(false);
    setMode("doubles");
    setScoreCategory(defaultCategory("doubles"));
    setMatchCount(STARTING_MATCHES);
    setSessionId(createSessionId());
    setPartnerLocks([]);
    setLockA("");
    setLockB("");
    setFixedPartnerMode(initialFixedPartnerMode);
    setError(null);
    setNotice("Sesi baru dimulai. Tambahkan pemain untuk menyusun jadwal berikutnya.");
  };

  const applyPartnerLocks = (nextLocks: PartnerLock[], message: string) => {
    setPartnerLocks(nextLocks);
    if (!meta) return;
    applySchedule(players, meta.mode, meta.count, message, { partnerLocks: nextLocks });
  };

  const toggleFixedPartnerMode = () => {
    if (scheduleLocked) {
      setError(
        "Pasangan tetap tidak bisa diubah setelah ada skor tersimpan. Mulai sesi baru untuk mengubahnya."
      );
      setNotice(null);
      return;
    }
    const next = !fixedPartnerMode;
    setFixedPartnerMode(next);
    setError(null);
    if (!meta) {
      setNotice(
        next
          ? "Pasangan tetap aktif. Kunci dua pemain agar selalu bermain bersama."
          : "Pasangan tetap nonaktif."
      );
      return;
    }
    applySchedule(
      players,
      meta.mode,
      meta.count,
      next
        ? "Pasangan tetap aktif, jadwal dibuat ulang."
        : "Pasangan tetap nonaktif, jadwal dibuat ulang.",
      { fixedPartnerMode: next }
    );
  };

  const addPartnerLock = () => {
    if (!fixedPartnerMode) return;
    if (scheduleLocked) {
      setError(
        "Pasangan tetap tidak bisa diubah setelah ada skor tersimpan. Mulai sesi baru untuk mengubahnya."
      );
      setNotice(null);
      return;
    }
    if (mode !== "doubles") {
      setError("Pasangan tetap hanya berlaku untuk mode ganda.");
      setNotice(null);
      return;
    }
    if (!lockA || !lockB || lockA === lockB) {
      setError("Pilih dua pemain berbeda untuk dijadikan pasangan tetap.");
      setNotice(null);
      return;
    }
    if (lockedIds.has(lockA) || lockedIds.has(lockB)) {
      setError("Salah satu pemain sudah memiliki pasangan tetap.");
      setNotice(null);
      return;
    }
    const nextLocks = [...partnerLocks, { a: lockA, b: lockB }];
    setLockA("");
    setLockB("");
    setError(null);
    applyPartnerLocks(nextLocks, "Pasangan tetap ditambahkan, jadwal dibuat ulang.");
  };

  const removePartnerLock = (lock: PartnerLock) => {
    if (scheduleLocked) {
      setError(
        "Pasangan tetap tidak bisa diubah setelah ada skor tersimpan. Mulai sesi baru untuk mengubahnya."
      );
      setNotice(null);
      return;
    }
    const nextLocks = partnerLocks.filter(
      (item) => !(item.a === lock.a && item.b === lock.b)
    );
    setError(null);
    applyPartnerLocks(nextLocks, "Pasangan tetap dilepas, jadwal dibuat ulang.");
  };

  const handleSwap = (matchId: string, fromId: string, toId: string) => {
    const editedMatch = flatMatches.find((match) => match.id === matchId);
    if (!meta || !editedMatch || fromId === toId) return;

    // Jika ada match tersimpan pada ronde ini atau setelahnya, cukup ganti
    // pemain di ronde yang diedit agar match tersimpan tidak dibangun ulang.
    const hasSavedAtOrAfter = Array.from(savedRoundIndexes).some(
      (saved) => saved >= editedMatch.roundIndex
    );

    // Unsaved drafts are also discarded when the affected rounds are rebuilt.
    // Ask first so a host does not lose typed scores by accident.
    const hasPendingScores = flatMatches.some((match) => {
      if (hasSavedAtOrAfter) {
        if (match.roundIndex !== editedMatch.roundIndex) return false;
      } else if (match.roundIndex < editedMatch.roundIndex) {
        return false;
      }
      const draft = scores[match.id];
      return Boolean(
        draft &&
          draft.teams === teamsKey(match) &&
          (draft.scoreA.trim() !== "" || draft.scoreB.trim() !== "")
      );
    });
    if (hasPendingScores) {
      const confirmed =
        typeof window !== "undefined" &&
        window.confirm(
          "Match ini atau setelahnya punya skor yang belum disimpan. Skor tersebut akan dihapus saat pemain ditukar. Lanjutkan?"
        );
      if (!confirmed) return;
    }

    if (hasSavedAtOrAfter) {
      const round = rounds.find((item) => item.index === editedMatch.roundIndex);
      if (!round) return;
      const nextRounds = rounds.map((item) =>
        item.index === editedMatch.roundIndex
          ? (assignPlayerInRound(
              round,
              editedMatch.id,
              fromId,
              toId,
              savedMatchIds
            ) as MexicanoRound)
          : item
      );
      const limited = limitRoundsToMatchCount(nextRounds, flatMatches.length);
      setRounds(limited);
      pruneScores(limited);
      setError(null);
      setNotice("Pemain berhasil diganti. Match tersimpan tidak diubah.");
      return;
    }

    const result = regenerateAfterSwap({
      players,
      mode: meta.mode,
      seedOrder,
      rounds,
      roundIndex: editedMatch.roundIndex,
      fromId,
      toId,
      // Match setelah ronde yang diedit dibangun ulang; pasangan tetap harus
      // ikut dipertahankan agar kunci tidak hilang di sisa jadwal.
      partnerLocks: locksActive ? lockPairs : [],
    }) as { rounds: MexicanoRound[]; seedOrder: string[] };
    const limited = limitRoundsToMatchCount(result.rounds, flatMatches.length);

    setRounds(limited);
    setSeedOrder(result.seedOrder);
    pruneScores(limited);
    setError(null);
    setNotice(
      flatMatches.some((match) => match.roundIndex > editedMatch.roundIndex)
        ? "Pemain diganti. Match setelah ini dibuat ulang otomatis."
        : "Pemain berhasil diganti."
    );
  };

  const copySchedule = async () => {
    const lines = [
      `Mexicano ${mode === "singles" ? "Tunggal" : "Ganda"} — ${flatMatches.length} match`,
    ];
    flatMatches.forEach((match, index) => {
      const teamA = match.teamA.map((id) => nameById.get(id) ?? "Pemain").join(" & ");
      const teamB = match.teamB.map((id) => nameById.get(id) ?? "Pemain").join(" & ");
      lines.push(`Match ${index + 1}: ${teamA} vs ${teamB}`);
    });

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setNotice("Jadwal disalin ke clipboard.");
      setError(null);
    } catch {
      setError("Browser menolak menyalin jadwal. Salin manual dari layar.");
    }
  };

  const draftFor = (match: FlatMatch): MatchScoreDraft => {
    const draft = scores[match.id];
    return draft && draft.teams === teamsKey(match) ? draft : emptyScoreDraft(match);
  };

  const updateScore = (
    match: FlatMatch,
    field: "scoreA" | "scoreB",
    value: string
  ) => {
    const clean = value.replace(/[^\d]/g, "").slice(0, 2);
    const existing = draftFor(match);
    if (!canTypeScore(existing.status)) return;
    setScores((current) => ({
      ...current,
      [match.id]: {
        ...existing,
        [field]: clean,
        status: existing.status === "editing" ? "editing" : "idle",
        error: null,
      },
    }));
  };

  const validateScore = (draft: MatchScoreDraft): string | null => {
    if (draft.scoreA.trim() === "" || draft.scoreB.trim() === "") {
      return "Isi skor kedua tim.";
    }
    const scoreA = Number(draft.scoreA);
    const scoreB = Number(draft.scoreB);
    if (
      !Number.isInteger(scoreA) ||
      !Number.isInteger(scoreB) ||
      scoreA < 0 ||
      scoreB < 0
    ) {
      return "Skor harus bilangan bulat dan tidak negatif.";
    }
    if (scoreA === scoreB) return "Skor tidak boleh seri.";
    return null;
  };

  /**
   * Menyimpan skor baru, atau memperbarui skor yang sudah pernah dikirim.
   *
   * Saat draft berstatus `editing`, `savedMatchId` sudah diketahui sehingga
   * permintaan dikirim ke endpoint PATCH yang hanya mengubah skor match itu.
   * Susunan pemain tidak diubah, jadi match tidak terduplikasi.
   */
  const saveScore = async (
    match: FlatMatch,
    index: number,
    draftInput?: MatchScoreDraft,
    options?: { silent?: boolean }
  ): Promise<boolean> => {
    const draft = draftInput ?? draftFor(match);
    if (draft.status === "saving") return false;
    if (draft.status === "saved") return true;

    const validation = validateScore(draft);
    if (validation) {
      setScores((current) => ({
        ...current,
        [match.id]: { ...draft, error: validation },
      }));
      return false;
    }
    if (isOffline()) {
      setScores((current) => ({
        ...current,
        [match.id]: { ...draft, error: ERROR_NETWORK },
      }));
      return false;
    }

    let team1 = [...match.teamA];
    let team2 = [...match.teamB];
    let score1 = Number(draft.scoreA);
    let score2 = Number(draft.scoreB);
    if (team2.includes(hostId) && !team1.includes(hostId)) {
      [team1, team2] = [team2, team1];
      [score1, score2] = [score2, score1];
    }

    const isUpdate = draft.status === "editing" && Boolean(draft.savedMatchId);

    setScores((current) => ({
      ...current,
      [match.id]: { ...draft, status: "saving", error: null },
    }));

    try {
      const response = isUpdate
        ? await fetch(`/api/host/matches/${draft.savedMatchId}/score`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              team1Score: score1,
              team2Score: score2,
              winnerTeam: score1 > score2 ? 1 : 2,
            }),
          })
        : await (async () => {
            const form = new FormData();
            form.set("matchDate", todayValue());
            form.set("category", scoreCategory);
            form.set("team1", JSON.stringify(team1));
            form.set("team2", JSON.stringify(team2));
            form.set("team1Score", String(score1));
            form.set("team2Score", String(score2));
            form.set("winnerTeam", String(score1 > score2 ? 1 : 2));
            form.set("source", "mexicano");
            form.set(
              "sourceId",
              `${sessionId || "local"}:${match.id}:${team1.join("-")}-${team2.join("-")}`
            );
            return fetch("/api/host/matches", { method: "POST", body: form });
          })();

      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        matchId?: string;
      };

      if (!response.ok || json.success === false || (!isUpdate && !json.matchId)) {
        setScores((current) => ({
          ...current,
          [match.id]: {
            ...draft,
            // Kembali ke `editing` agar perubahan yang gagal bisa dicoba lagi
            // tanpa harus menekan Edit sekali lagi.
            status: isUpdate ? "editing" : "idle",
            error: json.message || ERROR_GENERIC,
          },
        }));
        return false;
      }

      setScores((current) => ({
        ...current,
        [match.id]: {
          ...draft,
          status: "saved",
          savedMatchId: json.matchId ?? draft.savedMatchId ?? null,
          error: null,
        },
      }));
      setHasSavedScore(true);
      setError(null);
      if (!options?.silent) {
        setNotice(
          isUpdate
            ? `Skor Match ${index + 1} diperbarui dan menunggu konfirmasi ulang pemain.`
            : `Skor Match ${index + 1} tersimpan dan menunggu konfirmasi pemain.`
        );
      }
      return true;
    } catch (err) {
      logError("mexicano.score.submit", err, { matchId: match.id });
      setScores((current) => ({
        ...current,
        [match.id]: {
          ...draft,
          status: isUpdate ? "editing" : "idle",
          error: isOffline() ? ERROR_NETWORK : ERROR_GENERIC,
        },
      }));
      return false;
    }
  };

  /** Membuka kembali skor yang sudah tersimpan agar bisa diperbaiki host. */
  const startEditingScore = (match: FlatMatch) => {
    const draft = draftFor(match);
    if (!canEditScore(draft.status, draft.savedMatchId ?? null)) return;
    setScores((current) => ({
      ...current,
      [match.id]: { ...draft, status: "editing", error: null },
    }));
    setNotice(null);
    setError(null);
  };

  /** Membatalkan perubahan dan mengembalikan skor tersimpan terakhir. */
  const cancelEditingScore = (match: FlatMatch) => {
    const draft = draftFor(match);
    if (draft.status !== "editing") return;
    setScores((current) => ({
      ...current,
      [match.id]: { ...draft, status: "saved", error: null },
    }));
    setNotice(null);
    setError(null);
  };

  const submitAllScores = async () => {
    if (bulkSaving) return;

    const pending = flatMatches
      .map((match, index) => ({ match, index, draft: draftFor(match) }))
      // Match yang sedang diperbaiki (status `editing`) disimpan lewat tombol
      // "Simpan Perubahan" miliknya sendiri, bukan lewat simpan massal.
      .filter(({ draft }) => !isScoreLocked(draft.status));

    if (pending.length === 0) {
      setError(null);
      setNotice("Semua skor match sudah tersimpan.");
      return;
    }

    const filled = pending.filter(
      ({ draft }) => draft.scoreA.trim() !== "" || draft.scoreB.trim() !== ""
    );
    if (filled.length === 0) {
      setError("Isi skor match terlebih dahulu sebelum menyimpan.");
      setNotice(null);
      return;
    }

    if (isOffline()) {
      setError(ERROR_NETWORK);
      setNotice(null);
      return;
    }

    const invalid: { match: FlatMatch; draft: MatchScoreDraft; message: string }[] = [];
    for (const { match, draft } of filled) {
      const message = validateScore(draft);
      if (message) invalid.push({ match, draft, message });
    }
    if (invalid.length > 0) {
      setScores((current) => {
        const next = { ...current };
        for (const { match, draft, message } of invalid) {
          next[match.id] = { ...draft, error: message };
        }
        return next;
      });
      setError(`${invalid.length} match belum valid. Periksa skor yang ditandai merah.`);
      setNotice(null);
      return;
    }

    setBulkSaving(true);
    setError(null);
    setNotice(null);

    const failures: number[] = [];
    let savedCount = 0;
    for (const { match, index, draft } of filled) {
      const ok = await saveScore(match, index, draft, { silent: true });
      if (ok) savedCount += 1;
      else failures.push(index + 1);
    }

    setBulkSaving(false);
    if (failures.length > 0) {
      setError(`Skor Match ${failures.join(", ")} gagal disimpan. Coba lagi.`);
    } else {
      setNotice(`${savedCount} skor tersimpan dan menunggu konfirmasi pemain.`);
    }
  };

  const savedCount = flatMatches.reduce(
    (total, match) => total + (isScoreLocked(draftFor(match).status) ? 1 : 0),
    0
  );

  return (
    <div className="space-y-5">
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="h-4 w-4 text-matchpoin-tennis" />
            Daftar Mexicano
          </CardTitle>
          <CardDescription className="text-xs">
            Pilih pemain dari akun yang terdaftar di MATCHPOIN. Sistem memakai
            rating terbaru agar setiap match seimbang: total rating kedua tim
            dibuat sedekat mungkin, dan lawan tunggal dipilih dengan rating
            berdekatan. Bila rating belum lengkap, urutan daftar dipakai sebagai
            peringkat kekuatan.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {scheduleLocked && (
            <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-800 sm:flex-row sm:items-center sm:justify-between">
              <p>
                Skor sudah tersimpan, jadi mode dan urutan pemain dikunci agar hasil
                tidak berubah. Jumlah match tetap bisa ditambah lewat tombol +; match
                baru diisi pemain yang paling sedikit bermain. Anda juga tetap bisa
                menambah pemain pengganti dan menukar pemain pada match yang belum
                disimpan, walaupun jumlah main menjadi tidak rata.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0 gap-1.5 border-amber-300 bg-white text-amber-800"
                onClick={resetSession}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Mulai Sesi Baru
              </Button>
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            {MODE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                disabled={scheduleLocked}
                onClick={() => changeMode(option.value)}
                className={cn(
                  "rounded-xl border p-3 text-left transition-colors",
                  mode === option.value
                    ? "border-matchpoin-tennis bg-matchpoin-tennis/10"
                    : "border-slate-200 bg-white hover:bg-slate-50",
                  scheduleLocked && "cursor-not-allowed opacity-60 hover:bg-white"
                )}
              >
                <span className="block text-xs font-bold text-slate-800">{option.label}</span>
                <span className="mt-0.5 block text-[10px] text-slate-500">{option.hint}</span>
              </button>
            ))}
          </div>

          <div className="space-y-2">
            <Label className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Pemain Dipilih ({players.length})
            </Label>
            {players.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-xs text-slate-500">
                Belum ada pemain. Tambahkan pemain terdaftar di bawah.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {players.map((player, index) => (
                  <li key={player.id} className="flex items-center gap-2">
                    <span className="w-5 shrink-0 text-center text-[10px] font-bold text-slate-400">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800">
                      <span className="block truncate">
                        <PlayerName name={player.name} rating={player.rating} ratingClassName="font-medium text-[10px] text-slate-500" />
                      </span>
                    </span>
                    <div className="flex shrink-0 gap-1">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        disabled={scheduleLocked || index === 0}
                        onClick={() => movePlayer(index, -1)}
                        aria-label={`Naikkan ${player.name}`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8"
                        disabled={scheduleLocked || index === players.length - 1}
                        onClick={() => movePlayer(index, 1)}
                        aria-label={`Turunkan ${player.name}`}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                        disabled={scheduleLocked}
                        onClick={() => removePlayer(player.id)}
                        aria-label={`Hapus ${player.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <Label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                  Pasangan Tetap
                </Label>
                <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500">
                  Kunci dua pemain agar selalu bermain bersama sepanjang sesi. Pemain tanpa
                  pasangan tetap ikut rotasi seperti biasa.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={fixedPartnerMode ? "tennis" : "outline"}
                className={cn(
                  "h-8 shrink-0 text-[11px]",
                  fixedPartnerMode && "font-bold text-matchpoin-navy"
                )}
                disabled={scheduleLocked}
                onClick={toggleFixedPartnerMode}
              >
                {fixedPartnerMode ? "Aktif" : "Nonaktif"}
              </Button>
            </div>

            {fixedPartnerMode &&
              (mode !== "doubles" ? (
                <p className="text-[11px] text-amber-600">
                  Pasangan tetap hanya berlaku untuk mode ganda.
                </p>
              ) : (
                <>
                  {partnerLocks.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-500">
                      Belum ada pasangan dikunci. Pilih dua pemain di bawah.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {partnerLocks.map((lock) => (
                        <li
                          key={`${lock.a}-${lock.b}`}
                          className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5"
                        >
                          <span className="min-w-0 flex-1 truncate text-xs font-semibold text-emerald-800">
                            {nameById.get(lock.a) ?? "Pemain"} +{" "}
                            {nameById.get(lock.b) ?? "Pemain"}
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 shrink-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            disabled={scheduleLocked}
                            onClick={() => removePartnerLock(lock)}
                            aria-label="Lepas pasangan tetap"
                          >
                            <X className="h-3.5 w-3.5" />
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                    <select
                      value={lockA}
                      onChange={(event) => setLockA(event.target.value)}
                      disabled={scheduleLocked}
                      aria-label="Pemain pertama pasangan tetap"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 focus-visible:border-matchpoin-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      <option value="">Pemain 1</option>
                      {players
                        .filter((player) => !lockedIds.has(player.id))
                        .map((player) => (
                          <option key={player.id} value={player.id}>
                            {player.name}
                          </option>
                        ))}
                    </select>
                    <select
                      value={lockB}
                      onChange={(event) => setLockB(event.target.value)}
                      disabled={scheduleLocked}
                      aria-label="Pemain kedua pasangan tetap"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 focus-visible:border-matchpoin-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis disabled:cursor-not-allowed disabled:border-slate-200 disabled:bg-slate-100 disabled:text-slate-500"
                    >
                      <option value="">Pemain 2</option>
                      {players
                        .filter(
                          (player) => player.id !== lockA && !lockedIds.has(player.id)
                        )
                        .map((player) => (
                          <option key={player.id} value={player.id}>
                            {player.name}
                          </option>
                        ))}
                    </select>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-9 gap-1 text-[11px]"
                      disabled={scheduleLocked || !lockA || !lockB}
                      onClick={addPartnerLock}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Kunci
                    </Button>
                  </div>
                  {players.length - lockedIds.size === 1 && (
                    <p className="text-[10px] leading-relaxed text-amber-600">
                      Sisa satu pemain tanpa pasangan. Pemain bebas bermain berpasangan
                      sementara; jika jumlahnya ganjil, satu pemain akan selalu istirahat.
                    </p>
                  )}
                </>
              ))}
          </div>

          <div className="space-y-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 p-3">
            <Label htmlFor="mexicano-player-search" className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Tambah Pemain Terdaftar
            </Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                id="mexicano-player-search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari nama pemain MATCHPOIN..."
                className="h-9 pl-9 text-xs"
              />
            </div>
            {filteredCandidates.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                {candidates.length === 0
                  ? "Belum ada pemain terdaftar."
                  : query.trim()
                    ? "Tidak ada pemain yang cocok."
                    : "Semua pemain terdaftar sudah dipilih."}
              </p>
            ) : (
              <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {filteredCandidates.map((candidate) => (
                  <li
                    key={candidate.userId}
                    className="flex items-center gap-3 rounded-xl border border-slate-100 bg-white p-2.5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-semibold text-slate-800">
                        <PlayerName name={candidate.name} rating={candidate.currentRating} ratingClassName="font-medium text-[10px] text-slate-500" />
                      </span>
                      <span className="block text-[10px] text-slate-400">
                        {candidate.cityName || "Lokasi belum diisi"}
                      </span>
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1 text-[11px]"
                      onClick={() => addPlayer(candidate)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3 sm:grid-cols-[minmax(0,220px)_1fr] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="mexicano-match-count">Jumlah Match</Label>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-9 w-9 shrink-0"
                  disabled={!canGenerate || matchCount <= 1 || (scheduleLocked && matchCount <= savedMatchFloor)}
                  onClick={() => changeMatchCount(matchCount - 1)}
                  aria-label="Kurangi jumlah match"
                >
                  <Minus className="h-3.5 w-3.5" />
                </Button>
                <Input
                  id="mexicano-match-count"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  value={matchCountText}
                  disabled={!canGenerate}
                  onChange={(event) =>
                    setMatchCountText(event.target.value.replace(/\D/g, ""))
                  }
                  onBlur={commitMatchCount}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      commitMatchCount();
                      event.currentTarget.blur();
                    }
                  }}
                  className="h-9 text-center text-xs font-bold"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-9 w-9 shrink-0"
                  disabled={!canGenerate || matchCount >= maxMatches}
                  onClick={addMatch}
                  aria-label="Tambah jumlah match"
                >
                  <Plus className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <Button
                type="button"
                variant="tennis"
                size="sm"
                className="h-9 gap-1.5 font-bold text-matchpoin-navy"
                disabled={!canGenerate || scheduleLocked}
                onClick={generate}
              >
                {flatMatches.length > 0 ? (
                  <RefreshCw className="h-3.5 w-3.5" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {flatMatches.length > 0 ? "Buat Ulang Jadwal" : "Generate Jadwal"}
              </Button>
            </div>
          </div>

          {!canGenerate ? (
            <p className="text-[11px] text-slate-500">
              Butuh minimal {minPlayers} pemain terdaftar untuk mode ini.
            </p>
          ) : (
            <p className="text-[11px] text-slate-500">
              Total {matchCount} match. Maksimal {maxMatches} match untuk{" "}
              {players.length} pemain.
              {restCount > 0
                ? " Sebagian pemain istirahat bergiliran agar jumlah bermain seimbang."
                : ""}
            </p>
          )}
        </CardContent>
      </Card>

      {flatMatches.length > 0 && (
        <>
          <Card className="border-slate-200">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Keadilan Jumlah Bermain</CardTitle>
                {summary && (
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-[10px]",
                      summary.spread <= 1
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border-amber-200 bg-amber-50 text-amber-700"
                    )}
                  >
                    {summary.spread === 0
                      ? "Semua pemain bermain sama banyak"
                      : summary.spread === 1
                        ? "Distribusi merata (selisih 1 pertandingan)"
                        : `Selisih maksimal ${summary.spread} pertandingan`}
                  </Badge>
                )}
              </div>
              <CardDescription className="text-xs">
                Ganti pemain langsung di match mana pun bila ada kendala. Match
                setelahnya otomatis dibuat ulang dan jumlah bermain tetap dijaga
                seimbang.
              </CardDescription>
            </CardHeader>
            {summary && (
              <CardContent>
                <ul className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {players.map((player) => (
                    <li
                      key={player.id}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate font-semibold text-slate-700">
                        <PlayerName name={player.name} rating={player.rating} ratingClassName="font-medium text-[10px] text-slate-500" />
                      </span>
                      <span className="shrink-0 font-bold text-matchpoin-navy">
                        {summary.counts.get(player.id) ?? 0}x
                      </span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            )}
          </Card>

          <Card className="border-slate-200">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="text-base">Jadwal Pertandingan</CardTitle>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="text-[10px]">
                    {flatMatches.length} match
                  </Badge>
                  {locksActive && (
                    <Badge
                      variant="outline"
                      className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                    >
                      {partnerLocks.length} pasangan tetap
                    </Badge>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs"
                    onClick={() => void copySchedule()}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    Salin Jadwal
                  </Button>
                </div>
              </div>
              <CardDescription className="text-xs">
                Daftar total match, bukan jumlah lapangan atau ronde. Ganti pemain
                langsung di match setelah skor tersimpan terakhir. Match yang
                sudah tersimpan dikunci agar skor dan hasil ranking tidak berubah.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                      <ClipboardCheck className="h-4 w-4 text-matchpoin-tennis" />
                      Aturan Pertandingan
                    </p>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                      Saran format di bawah ini tidak mengikat. Host bebas memakai format lain; skor tidak memengaruhi MPR.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-9 shrink-0 gap-1.5 text-xs"
                      disabled={matchCount >= maxMatches}
                      onClick={addMatch}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Match
                    </Button>
                  </div>
                </div>
                <ul className="mt-3 space-y-1.5 border-t border-slate-200/70 pt-3 text-[11px] leading-relaxed text-slate-600">
                  <li>
                    <span className="font-semibold text-slate-700">Game scoring:</span>{" "}
                    15–30–40–Game.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-700">No deuce:</span>{" "}
                    Tidak ada advantage/deuce. Jika skor 40–40, poin berikutnya menentukan pemenang game.
                  </li>
                  <li>
                    <span className="font-semibold text-slate-700">Format:</span>{" "}
                    Race to {RACE_TO} poin (tidak wajib).
                  </li>
                  <li>
                    <span className="font-semibold text-slate-700">Court change:</span>{" "}
                    Bertukar sisi lapangan saat salah satu pihak mencapai 3 poin (tidak wajib).
                  </li>
                </ul>
              </div>
              <div className="space-y-2.5">
                {flatMatches.map((match, index) => {
                  const draft = draftFor(match);
                  const isSaved = draft.status === "saved";
                  const isSaving = draft.status === "saving";
                  const isEditing = draft.status === "editing";
                  // Pemain dikunci begitu skor pernah dikirim, termasuk saat
                  // host sedang memperbaiki skor, agar susunan tim tidak berubah.
                  // Pasangan tetap hanya mengunci susunan bila memang ada pasangan
                  // yang dikunci; menyalakan mode tanpa satu pun kunci tidak boleh
                  // mematikan dropdown pemain.
                  const partnerLineupLocked = locksActive;
                  const lineupLocked = isScoreLocked(draft.status) || isSaving || bulkSaving || partnerLineupLocked;
                  const scoreLocked = !canTypeScore(draft.status) || bulkSaving;
                  const comparison = ratingComparison(match);
                  return (
                    <div
                      key={match.id}
                      className={cn(
                        "rounded-xl border bg-white p-3 shadow-sm transition-colors",
                        isSaved ? "border-emerald-200 bg-emerald-50/30" : "border-slate-200"
                      )}
                    >
                      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="flex h-6 min-w-6 items-center justify-center rounded-md bg-matchpoin-navy px-1.5 text-[10px] font-bold text-white">
                            {index + 1}
                          </span>
                          <p className="text-xs font-bold text-slate-800">
                            Match {index + 1}
                          </p>
                          {isSaved && (
                            <Badge
                              variant="outline"
                              className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                            >
                              Skor tersimpan
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isEditing && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-8 gap-1 text-[11px]"
                              disabled={isSaving}
                              onClick={() => cancelEditingScore(match)}
                            >
                              <X className="h-3.5 w-3.5" /> Batal
                            </Button>
                          )}
                          {isSaved && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-8 gap-1 text-[11px]"
                              disabled={bulkSaving || !draft.savedMatchId}
                              onClick={() => startEditingScore(match)}
                            >
                              <Pencil className="h-3.5 w-3.5" /> Edit Skor
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant={isEditing ? "tennis" : "outline"}
                            size="sm"
                            className={cn(
                              "gap-1.5 text-xs",
                              isEditing && "font-bold text-matchpoin-navy"
                            )}
                            disabled={isSaved || isSaving || bulkSaving}
                            onClick={() => void saveScore(match, index)}
                          >
                            {isSaving ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Save className="h-3.5 w-3.5" />
                            )}
                            {scoreButtonLabel(draft.status)}
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr] sm:items-center">
                        <div className="space-y-1.5 rounded-lg bg-slate-50 p-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            Tim A
                          </p>
                          {match.teamA.map((playerId, slot) => (
                            <PlayerSlot
                              key={`${match.id}-a-${slot}`}
                              value={playerId}
                              options={selectablePlayers(
                                players,
                                filledSlotIds(match.teamA, match.teamB),
                                playerId
                              )}
                              nameById={nameById}
                              disabled={lineupLocked}
                              onChange={(nextId) => handleSwap(match.id, playerId, nextId)}
                              label={`Match ${index + 1} tim A pemain ${slot + 1}`}
                            />
                          ))}
                        </div>
                        <span className="px-1 text-center text-[10px] font-bold uppercase text-slate-400">
                          vs
                        </span>
                        <div className="space-y-1.5 rounded-lg bg-slate-50 p-2">
                          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                            Tim B
                          </p>
                          {match.teamB.map((playerId, slot) => (
                            <PlayerSlot
                              key={`${match.id}-b-${slot}`}
                              value={playerId}
                              options={selectablePlayers(
                                players,
                                filledSlotIds(match.teamA, match.teamB),
                                playerId
                              )}
                              nameById={nameById}
                              disabled={lineupLocked}
                              onChange={(nextId) => handleSwap(match.id, playerId, nextId)}
                              label={`Match ${index + 1} tim B pemain ${slot + 1}`}
                            />
                          ))}
                        </div>
                      </div>

                      {comparison && (
                        <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                          <span>
                            Total rating Tim A{" "}
                            <span className="font-semibold text-slate-700">
                              {Math.round(comparison.teamA)}
                            </span>
                          </span>
                          <span>
                            Tim B{" "}
                            <span className="font-semibold text-slate-700">
                              {Math.round(comparison.teamB)}
                            </span>
                          </span>
                          <span
                            className={cn(
                              "font-semibold",
                              comparison.balanced ? "text-emerald-600" : "text-amber-600"
                            )}
                          >
                            selisih {Math.round(comparison.gap)}
                          </span>
                        </p>
                      )}
                      {lineupLocked && (
                        <p className="mt-1 text-[10px] text-amber-600">
                          {isScoreLocked(draft.status) || isSaving
                            ? "Pemain match ini dikunci karena skornya sudah tersimpan."
                            : partnerLineupLocked
                              ? "Pasangan tetap aktif. Lepas kunci pasangan di daftar pemain untuk mengganti susunan."
                              : "Pemain dikunci sementara proses penyimpanan berjalan."}
                        </p>
                      )}

                      <div className="mt-2.5 flex flex-wrap items-end gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
                        <div className="space-y-1">
                          <Label
                            htmlFor={`mexicano-score-a-${match.id}`}
                            className="text-[10px] text-slate-500"
                          >
                            Skor Tim A
                          </Label>
                          <Input
                            id={`mexicano-score-a-${match.id}`}
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={draft.scoreA}
                            disabled={scoreLocked}
                            onChange={(event) =>
                              updateScore(match, "scoreA", event.target.value)
                            }
                            className="h-8 w-16 text-center text-xs font-bold"
                          />
                        </div>
                        <span className="pb-1.5 text-sm font-bold text-slate-300">:</span>
                        <div className="space-y-1">
                          <Label
                            htmlFor={`mexicano-score-b-${match.id}`}
                            className="text-[10px] text-slate-500"
                          >
                            Skor Tim B
                          </Label>
                          <Input
                            id={`mexicano-score-b-${match.id}`}
                            type="number"
                            min={0}
                            inputMode="numeric"
                            value={draft.scoreB}
                            disabled={scoreLocked}
                            onChange={(event) =>
                              updateScore(match, "scoreB", event.target.value)
                            }
                            className="h-8 w-16 text-center text-xs font-bold"
                          />
                        </div>
                        {isSaved && (
                          <span className="flex flex-wrap items-center gap-1.5 pb-1.5 text-[10px] text-emerald-600">
                            <CheckCircle2 className="h-3 w-3" />
                            Menunggu konfirmasi pemain
                            {draft.savedMatchId && (
                              <Link
                                href={`/matches/${draft.savedMatchId}`}
                                className="font-semibold text-matchpoin-navy underline"
                              >
                                Lihat
                              </Link>
                            )}
                          </span>
                        )}
                        {isEditing && (
                          <span className="flex flex-wrap items-center gap-1.5 pb-1.5 text-[10px] text-amber-700">
                            <Pencil className="h-3 w-3" />
                            Mode perbaikan skor — simpan ulang untuk menerapkan.
                          </span>
                        )}
                        {draft.error && (
                          <span className="pb-1.5 text-[10px] text-rose-600">
                            {draft.error}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-col gap-2 border-t border-slate-200 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-[11px] text-slate-500">
                  {savedCount} dari {flatMatches.length} match tersimpan dan menunggu
                  konfirmasi pemain.
                </p>
                <Button
                  type="button"
                  variant="tennis"
                  size="sm"
                  className="h-9 gap-1.5 font-bold text-matchpoin-navy sm:w-auto"
                  disabled={bulkSaving || savedCount === flatMatches.length}
                  onClick={() => void submitAllScores()}
                >
                  {bulkSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Save className="h-3.5 w-3.5" />
                  )}
                  {bulkSaving ? "Menyimpan semua..." : "Simpan Semua Skor"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}

      {error && (
        <p className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
      {notice && (
        <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {notice}
        </p>
      )}
    </div>
  );
}

interface PlayerSlotProps {
  value: string;
  options: SelectedPlayer[];
  nameById: Map<string, string>;
  onChange: (nextId: string) => void;
  label: string;
  disabled?: boolean;
}

function PlayerSlot({
  value,
  options,
  nameById,
  onChange,
  label,
  disabled = false,
}: PlayerSlotProps) {
  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      disabled={disabled}
      className={cn(
        "h-9 w-full rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 focus-visible:border-matchpoin-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis",
        disabled && "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-500"
      )}
    >
      {!options.some((option) => option.id === value) && (
        <option value={value}>{nameById.get(value) ?? "Pemain"}</option>
      )}
      {options.map((option, index) => (
        <option key={option.id} value={option.id}>
          {index + 1}. {formatPlayerName(option.name, option.rating ?? null)}
        </option>
      ))}
    </select>
  );
}