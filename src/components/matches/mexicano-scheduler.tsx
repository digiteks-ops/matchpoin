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
import {
  MATCH_CATEGORY_LABELS,
  VALID_CATEGORIES,
  type MatchCategory,
} from "@/lib/matches/constants";
import {
  flattenRounds,
  generateSchedule,
  isSwapSafe,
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
  Plus,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Users,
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
  status: "idle" | "saving" | "saved";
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
      draft.status === "saving" ? { ...draft, status: "idle" } : draft;
  }
  return restored;
}

export function MexicanoScheduler({ candidates, hostId }: MexicanoSchedulerProps) {
  const [players, setPlayers] = useState<SelectedPlayer[]>([]);
  const [mode, setMode] = useState<MexicanoMode>("doubles");
  const [matchCount, setMatchCount] = useState(STARTING_MATCHES);
  const [rounds, setRounds] = useState<MexicanoRound[]>([]);
  const [seedOrder, setSeedOrder] = useState<string[]>([]);
  const [meta, setMeta] = useState<ScheduleMeta | null>(null);
  const [scores, setScores] = useState<Record<string, MatchScoreDraft>>({});
  const [scoreCategory, setScoreCategory] = useState<MatchCategory>("mens_doubles");
  const [hasSavedScore, setHasSavedScore] = useState(false);
  const [categoryTouched, setCategoryTouched] = useState(false);
  const [sessionId, setSessionId] = useState("");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [bulkSaving, setBulkSaving] = useState(false);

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
      if (draft && draft.teams === teamsKey(match) && draft.status === "saved") {
        indexes.add(match.roundIndex);
      }
    }
    return indexes;
  }, [flatMatches, scores]);
  const latestSavedRoundIndex = useMemo(
    () => (savedRoundIndexes.size > 0 ? Math.max(...Array.from(savedRoundIndexes)) : -1),
    [savedRoundIndexes]
  );
  const hasAnySavedScore = savedRoundIndexes.size > 0;
  const scheduleLocked = hasAnySavedScore;

  const scoreCategoryOptions = useMemo(
    () =>
      VALID_CATEGORIES.filter((value) =>
        mode === "singles" ? value.includes("singles") : value.includes("doubles")
      ).map((value) => ({ value, label: MATCH_CATEGORY_LABELS[value] })),
    [mode]
  );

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
      "Skor sudah tersimpan. Jadwal, mode, dan daftar pemain dikunci agar hasil tidak berubah. Gunakan Mulai Sesi Baru untuk menyusun sesi berikutnya."
    );
  };

  useEffect(() => {
    if (!canGenerate || maxMatches <= 0) return;
    if (matchCount > maxMatches) setMatchCount(maxMatches);
  }, [canGenerate, maxMatches, matchCount]);

  useEffect(() => {
    if (categoryLocked || categoryTouched) return;
    const suggested = suggestedCategory(mode, players);
    if (suggested) setScoreCategory(suggested);
  }, [categoryLocked, categoryTouched, mode, players]);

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
          categoryTouched?: boolean;
          sessionId?: string;
        };
        if (typeof parsed.sessionId === "string" && parsed.sessionId) {
          restoredSessionId = parsed.sessionId;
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
                : Object.values(restoredScores).some(
                    (draft) => draft.status === "saved"
                  )
            );
            setCategoryTouched(parsed.categoryTouched === true);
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
          categoryTouched,
          sessionId,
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
    categoryTouched,
    sessionId,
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
    options?: { seedOrder?: string[] }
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
    const limited = generateSchedule({
      players: corePlayers,
      mode: nextMode,
      seedOrder: seed,
      matchCount: safeCount,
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

  const syncAfterRosterChange = (nextPlayers: SelectedPlayer[]) => {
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
      "Daftar pemain berubah, jadwal dibuat ulang."
    );
  };

  const addPlayer = (candidate: MexicanoCandidate) => {
    if (scheduleLocked) {
      guardScheduleLocked();
      return;
    }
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
    setPlayers(next);
    syncAfterRosterChange(next);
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

  const changeMatchCount = (value: number) => {
    if (scheduleLocked) {
      guardScheduleLocked();
      return;
    }
    const max = Math.max(1, maxMatchesForRoster(players, mode));
    const count = Math.min(max, Math.max(1, Math.floor(value) || 1));
    setMatchCount(count);
    if (meta) {
      applySchedule(
        players,
        meta.mode,
        count,
        `Jumlah match diubah menjadi ${count}.`,
        { seedOrder }
      );
    }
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
    if (scheduleLocked) {
      guardScheduleLocked();
      return;
    }
    if (!meta) return;
    const max = maxMatchesForRoster(players, meta.mode);
    if (meta.count >= max) {
      setError(`Maksimal ${max} match untuk ${players.length} pemain.`);
      setNotice(null);
      return;
    }
    const count = meta.count + 1;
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
    setCategoryTouched(false);
    setMode("doubles");
    setScoreCategory(defaultCategory("doubles"));
    setMatchCount(STARTING_MATCHES);
    setSessionId(createSessionId());
    setError(null);
    setNotice("Sesi baru dimulai. Tambahkan pemain untuk menyusun jadwal berikutnya.");
  };

  const handleSwap = (matchId: string, fromId: string, toId: string) => {
    const editedMatch = flatMatches.find((match) => match.id === matchId);
    if (!meta || !editedMatch || fromId === toId) return;

    // Rebuilding later rounds would drop any saved score from the edited round
    // onwards. Block the override instead of silently invalidating results.
    if (!isSwapSafe(savedRoundIndexes, editedMatch.roundIndex)) {
      setNotice(null);
      setError(
        "Match ini atau match setelahnya sudah memiliki skor tersimpan. Tukar pemain dibatalkan agar skor dan hasil ranking tidak berubah."
      );
      return;
    }

    // Unsaved drafts are also discarded when the affected rounds are rebuilt.
    // Ask first so a host does not lose typed scores by accident.
    const hasPendingScores = flatMatches.some((match) => {
      if (match.roundIndex < editedMatch.roundIndex) return false;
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

    const result = regenerateAfterSwap({
      players,
      mode: meta.mode,
      seedOrder,
      rounds,
      roundIndex: editedMatch.roundIndex,
      fromId,
      toId,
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
    setScores((current) => {
      const existing =
        current[match.id] && current[match.id].teams === teamsKey(match)
          ? current[match.id]
          : emptyScoreDraft(match);
      return {
        ...current,
        [match.id]: {
          ...existing,
          [field]: clean,
          status: existing.status === "saved" ? "saved" : "idle",
          error: null,
        },
      };
    });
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
    if (Math.max(scoreA, scoreB) !== RACE_TO) {
      return `Format Race to ${RACE_TO}: pemenang harus mencapai ${RACE_TO} poin.`;
    }
    return null;
  };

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

    setScores((current) => ({
      ...current,
      [match.id]: { ...draft, status: "saving", error: null },
    }));

    try {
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

      const response = await fetch("/api/host/matches", {
        method: "POST",
        body: form,
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        matchId?: string;
      };

      if (!response.ok || json.success === false || !json.matchId) {
        setScores((current) => ({
          ...current,
          [match.id]: {
            ...draft,
            status: "idle",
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
          savedMatchId: json.matchId ?? null,
          error: null,
        },
      }));
      setHasSavedScore(true);
      setError(null);
      if (!options?.silent) {
        setNotice(
          `Skor Match ${index + 1} tersimpan dan menunggu konfirmasi pemain.`
        );
      }
      return true;
    } catch (err) {
      logError("mexicano.score.submit", err, { matchId: match.id });
      setScores((current) => ({
        ...current,
        [match.id]: {
          ...draft,
          status: "idle",
          error: isOffline() ? ERROR_NETWORK : ERROR_GENERIC,
        },
      }));
      return false;
    }
  };

  const submitAllScores = async () => {
    if (bulkSaving) return;

    const pending = flatMatches
      .map((match, index) => ({ match, index, draft: draftFor(match) }))
      .filter(({ draft }) => draft.status !== "saved");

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
    (total, match) => total + (draftFor(match).status === "saved" ? 1 : 0),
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
                Skor sudah tersimpan, jadi jadwal, mode, dan daftar pemain dikunci
                agar hasil ranking tidak berubah. Tukar pemain masih bisa pada match
                setelah skor tersimpan terakhir.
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
                disabled={scheduleLocked}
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
                      disabled={scheduleLocked}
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
                  disabled={!canGenerate || scheduleLocked || matchCount <= 1}
                  onClick={() => changeMatchCount(matchCount - 1)}
                  aria-label="Kurangi jumlah match"
                >
                  <Minus className="h-3.5 w-3.5" />
                </Button>
                <Input
                  id="mexicano-match-count"
                  type="number"
                  min={1}
                  max={maxMatches || undefined}
                  value={matchCount}
                  disabled={!canGenerate || scheduleLocked}
                  onChange={(event) => changeMatchCount(Number(event.target.value))}
                  className="h-9 text-center text-xs font-bold"
                />
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  className="h-9 w-9 shrink-0"
                  disabled={!canGenerate || scheduleLocked || matchCount >= maxMatches}
                  onClick={() => changeMatchCount(matchCount + 1)}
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
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
                      <ClipboardCheck className="h-4 w-4 text-matchpoin-tennis" />
                      Catat Hasil
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Format Race to {RACE_TO}. Pemenang harus mencapai {RACE_TO} poin
                      dan skor tidak boleh seri.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1.5 text-xs"
                      disabled={scheduleLocked || matchCount >= maxMatches}
                      onClick={addMatch}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Tambah Match
                    </Button>
                    <Button
                      type="button"
                      variant="tennis"
                      size="sm"
                      className="gap-1.5 font-bold text-matchpoin-navy"
                      disabled={bulkSaving}
                      onClick={() => void submitAllScores()}
                    >
                      {bulkSaving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      {bulkSaving ? "Menyimpan semua..." : "Simpan Semua"}
                    </Button>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-slate-200/70 pt-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="mexicano-score-category" className="text-[11px]">
                      Kategori Skor
                    </Label>
                    <select
                      id="mexicano-score-category"
                      value={scoreCategory}
                      disabled={categoryLocked || bulkSaving}
                      onChange={(event) =>
                        setScoreCategory(event.target.value as MatchCategory)
                      }
                      className={cn(
                        "h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs text-slate-800 focus-visible:border-matchpoin-navy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-matchpoin-tennis",
                        (categoryLocked || bulkSaving) &&
                          "cursor-not-allowed bg-slate-100 text-slate-500"
                      )}
                    >
                      {scoreCategoryOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="pb-1.5 text-[11px] text-slate-500">
                    {savedCount} dari {flatMatches.length} match tersimpan.
                  </p>
                </div>
              </div>
              <div className="space-y-2.5">
                {flatMatches.map((match, index) => {
                  const draft = draftFor(match);
                  const isSaved = draft.status === "saved";
                  const isSaving = draft.status === "saving";
                  const scoreLocked = latestSavedRoundIndex >= match.roundIndex;
                  const slotsLocked = isSaving || bulkSaving || scoreLocked;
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
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="gap-1.5 text-xs"
                          disabled={isSaved || isSaving || bulkSaving}
                          onClick={() => void saveScore(match, index)}
                        >
                          {isSaving ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Save className="h-3.5 w-3.5" />
                          )}
                          {isSaving ? "Menyimpan..." : isSaved ? "Tersimpan" : "Simpan Skor"}
                        </Button>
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
                              options={players}
                              nameById={nameById}
                              disabled={slotsLocked}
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
                              options={players}
                              nameById={nameById}
                              disabled={slotsLocked}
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
                      {scoreLocked && (
                        <p className="mt-1 text-[10px] text-amber-600">
                          Pemain dikunci karena match ini atau match setelahnya sudah
                          memiliki skor tersimpan.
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
                            max={RACE_TO}
                            inputMode="numeric"
                            value={draft.scoreA}
                            disabled={isSaved || isSaving || bulkSaving}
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
                            max={RACE_TO}
                            inputMode="numeric"
                            value={draft.scoreB}
                            disabled={isSaved || isSaving || bulkSaving}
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