"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Shuffle,
  Trash2,
  X,
} from "lucide-react";
import { formatPlayerName, formatRatingValue } from "@/lib/players/player-name-core.mjs";
import {
  appendRounds,
  assignPlayerInRound,
  flattenRounds,
  generateSchedule,
  maxMatchesForRoster,
  normalizeSeedOrder,
  playCountSummary,
  regenerateAfterSwap,
} from "@/lib/matches/mexicano-core.mjs";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { filledSlotIds, selectablePlayers } from "@/lib/matches/lineup-core.mjs";
import {
  canEditScore,
  canTypeScore,
  isScoreLocked,
  scoreButtonLabel,
} from "@/lib/matches/score-edit-core.mjs";
import type { MatchCategory } from "@/lib/matches/constants";

interface RotationParticipant {
  userId: string;
  fullName: string;
  rating: number | null;
}

interface RotationMatch {
  id: string;
  teamA: string[];
  teamB: string[];
}

interface RotationRound {
  index: number;
  matches: RotationMatch[];
  resting: string[];
}

interface RotationScoreDraft {
  scoreA: string;
  scoreB: string;
  status: "idle" | "saving" | "saved" | "editing";
  savedMatchId?: string | null;
  error?: string | null;
  teamsKey: string;
}

type FlatRotationMatch = RotationMatch & { roundIndex: number };

const STORAGE_PREFIX = "matchpoin:rotation:";

function todayValue(): string {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 10);
}

function teamsKey(match: RotationMatch): string {
  return `${match.teamA.join("-")}|${match.teamB.join("-")}`;
}

function emptyDraft(match: RotationMatch): RotationScoreDraft {
  return {
    scoreA: "",
    scoreB: "",
    status: "idle",
    savedMatchId: null,
    error: null,
    teamsKey: teamsKey(match),
  };
}

/**
 * Jadwal rotasi otomatis untuk Open Match ganda dengan lebih dari 4 pemain.
 * Memakai generator Mexicano: tim disarankan seimbang menurut MPR, nama pemain
 * selalu menampilkan rating, host dapat menukar pemain, dan setiap match punya
 * input skor sendiri. Match yang sudah disubmit langsung membekukan nama
 * pemain pada match tersebut.
 */
export function MatchRotationPanel({
  parentMatchId,
  hostId,
  category,
  participants,
  maxPlayers,
  mode,
  canManage,
  partnerLocks,
}: {
  parentMatchId: string;
  hostId: string;
  category: MatchCategory;
  participants: RotationParticipant[];
  maxPlayers: number;
  mode: "singles" | "doubles";
  canManage: boolean;
  /** Pasangan yang dikunci sejak pembuatan match (mode Fix Partner). */
  partnerLocks?: Array<[string, string]>;
}) {
  const router = useRouter();
  const players = useMemo(
    () =>
      participants.map((participant) => ({
        id: participant.userId,
        name: participant.fullName,
        rating: participant.rating ?? null,
      })),
    [participants]
  );
  // Hanya kunci yang menunjuk dua pemain terkonfirmasi dan tidak bertabrakan
  // yang diteruskan ke generator Mexicano.
  const lockPairs = useMemo(() => {
    const known = new Set(players.map((player) => player.id));
    const seen = new Set<string>();
    const pairs: Array<[string, string]> = [];
    for (const lock of partnerLocks ?? []) {
      if (!Array.isArray(lock) || lock.length < 2) continue;
      const a = lock[0];
      const b = lock[1];
      if (!a || !b || a === b) continue;
      if (!known.has(a) || !known.has(b)) continue;
      if (seen.has(a) || seen.has(b)) continue;
      seen.add(a);
      seen.add(b);
      pairs.push([a, b]);
    }
    return pairs;
  }, [partnerLocks, players]);
  const [matchCount, setMatchCount] = useState(0);
  // Teks kolom "Jumlah match" dipisah dari angka jadwal supaya host bisa
  // menghapus isinya dulu saat mengganti angka. Angka baru dipakai setelah
  // Enter atau saat kolom ditinggalkan, bukan di setiap ketikan.
  const [matchCountText, setMatchCountText] = useState("0");
  const [rounds, setRounds] = useState<RotationRound[]>([]);
  const [seedOrder, setSeedOrder] = useState<string[]>([]);
  const [scores, setScores] = useState<Record<string, RotationScoreDraft>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [capacityInput, setCapacityInput] = useState(String(maxPlayers));
  const [capacitySaving, setCapacitySaving] = useState(false);
  const [restored, setRestored] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Menyimpan berapa match yang sudah dikunci. Selama ada match tersimpan,
  // perubahan daftar pemain (misalnya pemain pulang / pengganti masuk) tidak
  // boleh membuat ulang jadwal karena akan menghapus hasil yang sudah dikirim.
  const savedCountRef = useRef(0);

  const storageKey = `${STORAGE_PREFIX}${parentMatchId}`;

  useEffect(() => {
    savedCountRef.current = Object.values(scores).filter(
      (draft) => draft?.status === "saved"
    ).length;
  }, [scores]);

  useEffect(() => {
    if (savedCountRef.current > 0) return;
    const seeded = normalizeSeedOrder(players, players.map((player) => player.id));
    const max = maxMatchesForRoster(players, mode);
    const target = Math.min(max, Math.max(players.length, 4));
    setSeedOrder(seeded);
    setMatchCount(target);
    setRounds(
      generateSchedule({
        players,
        mode,
        seedOrder: seeded,
        matchCount: target,
        partnerLocks: lockPairs,
      })
    );
  }, [players, mode, lockPairs]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as
          | Record<string, RotationScoreDraft>
          | {
              version?: number;
              rounds?: RotationRound[];
              seedOrder?: string[];
              matchCount?: number;
              scores?: Record<string, RotationScoreDraft>;
            };
        if (parsed && parsed.version === 2) {
          const stored = parsed as {
            rounds?: RotationRound[];
            seedOrder?: string[];
            matchCount?: number;
            scores?: Record<string, RotationScoreDraft>;
          };
          if (stored.scores && typeof stored.scores === "object") {
            // `editing` berarti perubahan yang belum terkirim tidak boleh
            // dianggap tersimpan setelah halaman dimuat ulang.
            const restoredScores: Record<string, RotationScoreDraft> = {};
            for (const [matchId, draft] of Object.entries(stored.scores)) {
              if (!draft || typeof draft !== "object") continue;
              restoredScores[matchId] =
                draft.status === "saving"
                  ? { ...draft, status: "idle" }
                  : draft.status === "editing"
                  ? { ...draft, status: "saved" }
                  : draft;
            }
            setScores(restoredScores);
          }
          if (Array.isArray(stored.rounds) && stored.rounds.length > 0) {
            setRounds(stored.rounds);
            setSeedOrder(Array.isArray(stored.seedOrder) ? stored.seedOrder : []);
            if (Number.isFinite(stored.matchCount)) {
              setMatchCount(Math.max(1, Math.floor(stored.matchCount as number)));
            }
          }
        } else if (parsed && typeof parsed === "object") {
          // Format lama hanya menyimpan draft skor.
          setScores(parsed as Record<string, RotationScoreDraft>);
        }
      }
    } catch {
      // Cache lokal yang rusak tidak boleh menghalangi host menyusun ulang.
    }
    setRestored(true);
  }, [storageKey]);

  useEffect(() => {
    if (!restored) return;
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          version: 2,
          rounds,
          seedOrder,
          matchCount,
          scores,
        })
      );
    } catch {
      // Abaikan kegagalan kuota / mode privat.
    }
  }, [restored, rounds, seedOrder, matchCount, scores, storageKey]);

  const maxMatches = Math.max(1, maxMatchesForRoster(players, mode));
  // Kolom jumlah match selalu mengikuti angka jadwal terbaru, kecuali saat
  // host sedang mengetik (mis. menghapus isi kolom untuk mengganti angkanya).
  useEffect(() => {
    setMatchCountText(String(matchCount));
  }, [matchCount]);
  const summary = playCountSummary(rounds, players);
  const nameById = useMemo(
    () =>
      new Map(
        players.map((player) => [
          player.id,
          formatPlayerName(player.name, player.rating),
        ])
      ),
    [players]
  );
  const ratingById = useMemo(
    () => new Map(players.map((player) => [player.id, Number(player.rating) || 0])),
    [players]
  );
  const flatMatches = useMemo(
    () => flattenRounds(rounds) as FlatRotationMatch[],
    [rounds]
  );
  const restingByRound = useMemo(
    () => new Map(rounds.map((round) => [round.index, round.resting])),
    [rounds]
  );

  const totalRating = (ids: string[]) =>
    ids.reduce((total, id) => total + (ratingById.get(id) ?? 0), 0);
  const nameOf = (id: string) => nameById.get(id) ?? "Pemain";

  useEffect(() => {
    setCapacityInput(String(maxPlayers));
  }, [maxPlayers]);

  const capacityDirty = Number(capacityInput) !== maxPlayers;

  /**
   * Menyimpan jumlah pemain ke server. Peserta yang sudah ada tetap dihitung
   * server sebagai batas bawah, jadi host tidak bisa "menghapus" slot pemain
   * yang sudah terdaftar lewat angka yang lebih kecil.
   */
  const saveCapacity = async () => {
    const target = Number(capacityInput);
    if (!Number.isInteger(target) || target < 1) {
      setError("Jumlah pemain harus bilangan bulat minimal 1.");
      return;
    }
    setCapacitySaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/matches/${parentMatchId}/capacity`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ capacity: target }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        maxPlayers?: number;
      };
      if (!response.ok || !json.success) {
        setError(json.message || "Gagal mengubah jumlah pemain.");
        return;
      }
      setNotice(json.message || `Jumlah pemain diubah menjadi ${target}.`);
      router.refresh();
    } catch (fetchError) {
      logError("match.capacity.update", fetchError, { matchId: parentMatchId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setCapacitySaving(false);
    }
  };

  const draftFor = (match: RotationMatch): RotationScoreDraft => {
    const draft = scores[match.id];
    return draft && draft.teamsKey === teamsKey(match) ? draft : emptyDraft(match);
  };

  const savedRoundIndexes = useMemo(() => {
    const result = new Set<number>();
    for (const match of flatMatches) {
      const draft = scores[match.id];
      if (draft && isScoreLocked(draft.status) && draft.teamsKey === teamsKey(match)) {
        result.add(match.roundIndex);
      }
    }
    return result;
  }, [flatMatches, scores]);

  const scheduleLocked = savedRoundIndexes.size > 0;

  // Hanya match yang sudah disubmit yang dikunci. Pemain pada match tersebut
  // tidak boleh dipindah ke match lain agar hasil tersimpan tidak berubah.
  // Status `editing` ikut dihitung: skor yang sedang diperbaiki masih terikat
  // pada susunan tim yang sudah tersimpan di server.
  const savedMatchIds = useMemo(() => {
    const result = new Set<string>();
    for (const match of flatMatches) {
      const draft = scores[match.id];
      if (draft && isScoreLocked(draft.status) && draft.teamsKey === teamsKey(match)) {
        result.add(match.id);
      }
    }
    return result;
  }, [flatMatches, scores]);

  // Batas aman saat jumlah match dikurangi setelah ada hasil tersimpan.
  const savedMatchFloor = useMemo(() => {
    let floor = 1;
    flatMatches.forEach((match, index) => {
      if (savedMatchIds.has(match.id)) floor = index + 1;
    });
    return floor;
  }, [flatMatches, savedMatchIds]);

  /**
   * Terapkan jumlah match baru ke jadwal.
   *
   * Mengembalikan jumlah match yang benar-benar dipakai, atau `null` bila
   * ketikan host ditolak (di atas batas atau di bawah hasil yang sudah
   * tersimpan) — kolom lalu dikembalikan ke jumlah match yang sedang dipakai.
   */
  const rebuild = (count: number, order: string[]): number | null => {
    const target = Math.min(Math.max(1, Math.floor(count) || 1), maxMatches);

    // Setelah ada skor tersimpan, jumlah match tetap bisa diubah tanpa
    // membangun ulang jadwal: menambah disambung di belakang, mengurangi hanya
    // match ujung yang belum tersimpan.
    if (scheduleLocked) {
      const current = flatMatches.length;
      if (target === current) return current;
      if (target > current) {
        const next = appendRounds({
          rounds,
          players,
          mode,
          seedOrder: order,
          count: target - current,
          partnerLocks: lockPairs,
        });
        if (next === rounds) {
          setError("Tidak dapat menambah match. Periksa jumlah pemain terkonfirmasi.");
          return null;
        }
        const added = flattenRounds(next).length;
        setRounds(next);
        setMatchCount(added);
        setError(null);
        setNotice(`${added - current} match ditambahkan. Match tersimpan tidak berubah.`);
        return added;
      }
      if (target < savedMatchFloor) {
        setError(
          `Minimal ${savedMatchFloor} match karena ada hasil yang sudah tersimpan.`
        );
        return null;
      }
      const keep = new Set(flatMatches.slice(0, target).map((match) => match.id));
      setRounds((currentRounds) =>
        currentRounds
          .map((round) => ({
            ...round,
            matches: round.matches.filter((match) => keep.has(match.id)),
          }))
          .filter((round) => round.matches.length > 0)
      );
      setMatchCount(target);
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
    setRounds(
      generateSchedule({
        players,
        mode,
        seedOrder: order,
        matchCount: target,
        partnerLocks: lockPairs,
      })
    );
    return target;
  };

  /**
   * Simpan isi kolom jumlah match setelah host selesai mengetik.
   *
   * Kolom boleh dikosongkan sementara supaya host bisa menghapus angka lama
   * lebih dulu. Nilai kosong, nol, atau bukan angka mengembalikan kolom ke
   * jumlah match yang sedang dipakai, bukan memaksa jadwal menjadi 1 match.
   */
  const commitMatchCount = () => {
    const parsed = Math.floor(Number(matchCountText));
    if (!Number.isFinite(parsed) || parsed < 1) {
      setMatchCountText(String(matchCount));
      return;
    }
    const applied = rebuild(parsed, seedOrder);
    if (applied !== null) setMatchCountText(String(applied));
    else setMatchCountText(String(matchCount));
  };

  /**
   * Tambah satu match tanpa menyentuh match yang sudah tersimpan.
   *
   * Setelah ada skor terkirim, jadwal tidak lagi dibangun ulang (itu akan
   * menghapus hasil yang sudah dikunci). Match baru disambung di belakang dengan
   * rotasi pemain yang paling sedikit bermain, jadi jumlah match tetap bisa
   * ditambah walaupun jadwal lama beku.
   */
  const appendMatch = () => {
    if (!canManage) return;
    setError(null);
    setNotice(null);
    const next = appendRounds({
      rounds,
      players,
      mode,
      seedOrder,
      count: 1,
      partnerLocks: lockPairs,
    });
    if (next === rounds) {
      setError("Tidak dapat menambah match. Periksa jumlah pemain terkonfirmasi.");
      return;
    }
    setRounds(next);
    const total = flattenRounds(next).length;
    setMatchCount(total);
    setNotice(`Match ${total} ditambahkan. Match yang sudah tersimpan tidak berubah.`);
  };

  const changeSlot = (match: FlatRotationMatch, fromId: string, toId: string) => {
    if (!toId || fromId === toId) return;
    if (!canManage) return;
    setError(null);

    // Jika ada match tersimpan pada ronde ini atau setelahnya, cukup ganti
    // pemain di ronde yang diedit. Regenerasi ronde berikutnya akan menimpa
    // match yang sudah dikunci.
    const hasSavedAtOrAfter = Array.from(savedRoundIndexes).some(
      (saved) => saved >= match.roundIndex
    );
    if (hasSavedAtOrAfter) {
      const round = rounds.find((item) => item.index === match.roundIndex);
      if (!round) return;
      const editedRound = assignPlayerInRound(
        round,
        match.id,
        fromId,
        toId,
        savedMatchIds
      ) as RotationRound;
      setRounds((current) =>
        current.map((item) =>
          item.index === match.roundIndex ? editedRound : item
        )
      );
      setNotice("Pemain berhasil diganti. Match yang sudah tersimpan tidak diubah.");
      return;
    }

    const result = regenerateAfterSwap({
      players,
      mode,
      seedOrder,
      rounds,
      roundIndex: match.roundIndex,
      fromId,
      toId,
      partnerLocks: lockPairs,
    });
    setRounds(result.rounds as RotationRound[]);
    setSeedOrder(result.seedOrder as string[]);
  };

  const shuffle = () => {
    if (scheduleLocked) {
      setError("Skor sudah tersimpan. Jadwal dikunci agar hasil tidak berubah.");
      return;
    }
    const nextOrder = [...seedOrder].reverse();
    setSeedOrder(nextOrder);
    setRounds(
      generateSchedule({
        players,
        mode,
        seedOrder: nextOrder,
        matchCount,
        partnerLocks: lockPairs,
      })
    );
  };

  const updateScore = (
    match: RotationMatch,
    field: "scoreA" | "scoreB",
    value: string
  ) => {
    const clean = value.replace(/[^\d]/g, "").slice(0, 2);
    const draft = draftFor(match);
    if (!canTypeScore(draft.status)) return;
    setScores((current) => ({
      ...current,
      [match.id]: { ...draft, [field]: clean, error: null },
    }));
  };

  const validateScore = (draft: RotationScoreDraft): string | null => {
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
   * Susunan pemain dan sourceId tidak berubah, jadi match tidak terduplikasi.
   */
  const saveScore = async (match: RotationMatch, index: number) => {
    const draft = draftFor(match);
    if (draft.status === "saving") return;

    const validation = validateScore(draft);
    if (validation) {
      setScores((current) => ({
        ...current,
        [match.id]: { ...draft, error: validation },
      }));
      return;
    }
    if (isOffline()) {
      setScores((current) => ({
        ...current,
        [match.id]: { ...draft, error: ERROR_NETWORK },
      }));
      return;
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
    setNotice(null);
    setError(null);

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
            form.set("category", category);
            form.set("team1", JSON.stringify(team1));
            form.set("team2", JSON.stringify(team2));
            form.set("team1Score", String(score1));
            form.set("team2Score", String(score2));
            form.set("winnerTeam", String(score1 > score2 ? 1 : 2));
            form.set("source", "mexicano");
            form.set(
              "sourceId",
              `${parentMatchId}:${match.id}:${team1.join("-")}-${team2.join("-")}`.slice(0, 300)
            );
            return fetch("/api/host/matches", { method: "POST", body: form });
          })();

      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        matchId?: string;
      };

      if (response.status === 409) {
        setScores((current) => ({
          ...current,
          [match.id]: { ...draft, status: "saved", savedMatchId: null, error: null },
        }));
        setNotice(`Skor Match ${index + 1} sudah tercatat sebelumnya.`);
        return;
      }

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
        return;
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
      setNotice(
        isUpdate
          ? `Skor Match ${index + 1} diperbarui dan menunggu konfirmasi ulang pemain.`
          : `Skor Match ${index + 1} tersimpan dan menunggu konfirmasi pemain.`
      );
    } catch (err) {
      logError("rotation.score.submit", err, { matchId: match.id });
      setScores((current) => ({
        ...current,
        [match.id]: {
          ...draft,
          status: isUpdate ? "editing" : "idle",
          error: isOffline() ? ERROR_NETWORK : ERROR_GENERIC,
        },
      }));
    }
  };

  /** Membuka kembali skor yang sudah tersimpan agar bisa diperbaiki host. */
  const startEditingScore = (match: RotationMatch) => {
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
  const cancelEditingScore = (match: RotationMatch) => {
    const draft = draftFor(match);
    if (draft.status !== "editing") return;
    setScores((current) => ({
      ...current,
      [match.id]: { ...draft, status: "saved", error: null },
    }));
    setNotice(null);
    setError(null);
  };

  const removeMatchLocally = (matchId: string) => {
    setRounds((current) =>
      current
        .map((round) => ({
          ...round,
          matches: round.matches.filter((item) => item.id !== matchId),
        }))
        .filter((round) => round.matches.length > 0)
    );
    setScores((current) => {
      const next = { ...current };
      delete next[matchId];
      return next;
    });
    setMatchCount((current) => Math.max(0, current - 1));
  };

  /**
   * Menghapus satu match dari susunan rotasi.
   *
   * Match yang belum disimpan cukup dibuang dari state lokal. Match yang sudah
   * tersimpan dikirim ke server lebih dulu: hasil `pending` boleh dihapus,
   * sedangkan hasil yang sudah `confirmed`/ditinjau ditolak server dan pesannya
   * ditampilkan. Tombol Hapus tetap terlihat agar host tahu alasannya.
   */
  const removeMatch = async (match: RotationMatch, index: number) => {
    if (!canManage || deletingId) return;
    const draft = draftFor(match);
    const savedId = draft.savedMatchId;
    const label = `Match ${index + 1}`;

    if (!savedId) {
      if (
        !window.confirm(
          `${label} belum disimpan. Hapus match ini dari susunan?`
        )
      ) {
        return;
      }
      removeMatchLocally(match.id);
      setNotice(`${label} dihapus dari susunan.`);
      setError(null);
      return;
    }

    if (
      !window.confirm(
        `${label} sudah disimpan. Hapus match ini beserta hasil yang belum dikonfirmasi?`
      )
    ) {
      return;
    }

    setDeletingId(match.id);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/host/matches/${savedId}`, {
        method: "DELETE",
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || json.success === false) {
        setError(json.message || "Gagal menghapus match.");
        return;
      }
      removeMatchLocally(match.id);
      setNotice(`${label} dihapus.`);
    } catch (err) {
      logError("rotation.match.delete", err, { matchId: match.id });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setDeletingId(null);
    }
  };

  if (players.length < 2) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">
        Butuh minimal {mode === "singles" ? 2 : 4} pemain terkonfirmasi untuk menyusun rotasi otomatis.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="max-w-sm text-[11px] text-slate-500">
          {mode === "doubles"
            ? "Rotasi 2 vs 2 otomatis. Tim disarankan seimbang menurut MPR; host tetap bisa menukar pemain."
            : "Rotasi 1 vs 1 otomatis dengan istirahat bergiliran."}
        </p>
        {canManage && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              Jumlah match
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                value={matchCountText}
                onChange={(event) => setMatchCountText(event.target.value.replace(/\D/g, ""))}
                onBlur={commitMatchCount}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    commitMatchCount();
                    event.currentTarget.blur();
                  }
                }}
                aria-label="Jumlah match"
                className="h-8 w-16 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700 disabled:bg-slate-100 disabled:text-slate-400"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
              Jumlah pemain
              <input
                type="number"
                min={Math.max(players.length, mode === "singles" ? 2 : 4)}
                value={capacityInput}
                disabled={capacitySaving}
                onChange={(event) => setCapacityInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && capacityDirty && !capacitySaving) {
                    event.preventDefault();
                    void saveCapacity();
                  }
                }}
                className="h-8 w-16 rounded-md border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-700 disabled:bg-slate-100 disabled:text-slate-400"
              />
            </label>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-[11px]"
              disabled={capacitySaving || !capacityDirty}
              onClick={() => void saveCapacity()}
            >
              {capacitySaving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Simpan
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-[11px]"
              disabled={matchCount >= maxMatches}
              onClick={appendMatch}
            >
              <Plus className="h-3.5 w-3.5" /> +1 Match
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1 text-[11px]"
              disabled={scheduleLocked}
              onClick={shuffle}
            >
              <RotateCcw className="h-3.5 w-3.5" /> Acak ulang
            </Button>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <Shuffle className="h-3.5 w-3.5" /> Jumlah main pemain
        </p>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {players.map((player) => (
            <div
              key={player.id}
              className="flex items-center justify-between rounded-lg bg-white px-2 py-1 text-[11px] text-slate-600"
            >
              <span className="truncate">{nameOf(player.id)}</span>
              <span className="font-semibold text-matchpoin-navy">
                {summary.counts.get(player.id) ?? 0}x
              </span>
            </div>
          ))}
        </div>
        <p className="mt-2 text-[10px] text-slate-500">
          {summary.spread <= 1
            ? "Semua pemain mendapat jumlah main yang merata."
            : `Selisih jumlah main ${summary.spread} match — sesuaikan jumlah match bila perlu.`}
        </p>
      </div>

      <div className="space-y-2.5">
        {flatMatches.map((match, index) => {
          const draft = draftFor(match);
          const isSaved = draft.status === "saved";
          const isSaving = draft.status === "saving";
          const isEditing = draft.status === "editing";
          // Saat mengedit, nama pemain tetap dikunci karena skor tersimpan
          // terikat pada susunan tim yang sudah dikirim ke server.
          const lineupLocked = isSaved || isEditing || isSaving || !canManage;
          // Saat `editing` input skor dibuka lagi agar host bisa memperbaikinya.
          const scoreLocked = !canTypeScore(draft.status) || !canManage;
          const teamARating = totalRating(match.teamA);
          const teamBRating = totalRating(match.teamB);
          const gap = Math.abs(teamARating - teamBRating);
          const resting = restingByRound.get(match.roundIndex) ?? [];
          return (
            <div
              key={match.id}
              className={`rounded-xl border bg-white p-3 shadow-sm transition-colors ${
                isSaved ? "border-emerald-200 bg-emerald-50/30" : "border-slate-200"
              }`}
            >
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex h-6 min-w-6 items-center justify-center rounded-md bg-matchpoin-navy px-1.5 text-[10px] font-bold text-white">
                    {index + 1}
                  </span>
                  <p className="text-xs font-bold text-slate-800">Match {index + 1}</p>
                  {isSaved && (
                    <Badge
                      variant="outline"
                      className="border-emerald-200 bg-emerald-50 text-[10px] text-emerald-700"
                    >
                      Skor tersimpan
                    </Badge>
                  )}
                </div>
                {canManage && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isEditing && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1 text-xs"
                        disabled={isSaving}
                        onClick={() => cancelEditingScore(match)}
                      >
                        <X className="h-3.5 w-3.5" />
                        Batal
                      </Button>
                    )}
                    {isSaved && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1 text-xs"
                        onClick={() => startEditingScore(match)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        Edit Skor
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant={isEditing ? "tennis" : "outline"}
                      size="sm"
                      className={`gap-1.5 text-xs ${isEditing ? "font-bold text-matchpoin-navy" : ""}`}
                      disabled={isSaved || isSaving}
                      onClick={() => void saveScore(match, index)}
                    >
                      {isSaving ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      {scoreButtonLabel(draft.status)}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="gap-1 text-xs text-red-600"
                      disabled={isSaving || deletingId === match.id}
                      onClick={() => void removeMatch(match, index)}
                    >
                      {deletingId === match.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Hapus
                    </Button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                <div className="space-y-1">
                  {match.teamA.map((id) => (
                    <PlayerSelect
                      key={`${match.id}-a-${id}`}
                      value={id}
                      options={selectablePlayers(
                        players,
                        filledSlotIds(match.teamA, match.teamB),
                        id
                      )}
                      disabled={lineupLocked}
                      onChange={(nextId) => changeSlot(match, id, nextId)}
                    />
                  ))}
                </div>
                <span className="text-[10px] font-bold uppercase text-matchpoin-tennis">vs</span>
                <div className="space-y-1">
                  {match.teamB.map((id) => (
                    <PlayerSelect
                      key={`${match.id}-b-${id}`}
                      value={id}
                      options={selectablePlayers(
                        players,
                        filledSlotIds(match.teamA, match.teamB),
                        id
                      )}
                      disabled={lineupLocked}
                      onChange={(nextId) => changeSlot(match, id, nextId)}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-500">
                <span>
                  MPR Tim A {formatRatingValue(teamARating) ?? "0"} · Tim B {formatRatingValue(teamBRating) ?? "0"}
                </span>
                <Badge
                  variant="outline"
                  className={gap <= 1 ? "text-[9px] text-emerald-700" : "text-[9px] text-amber-700"}
                >
                  {gap <= 1 ? "Seimbang" : `Selisih ${Math.round(gap)}`}
                </Badge>
              </div>

              {resting.length > 0 && (
                <p className="mt-1 text-[10px] text-slate-500">
                  Istirahat: {resting.map(nameOf).join(", ")}
                </p>
              )}

              <div className="mt-2.5 flex flex-wrap items-end gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
                <div className="space-y-1">
                  <label
                    htmlFor={`rotation-score-a-${match.id}`}
                    className="text-[10px] text-slate-500"
                  >
                    Skor Tim A
                  </label>
                  <input
                    id={`rotation-score-a-${match.id}`}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={draft.scoreA}
                    disabled={scoreLocked}
                    onChange={(event) => updateScore(match, "scoreA", event.target.value)}
                    className="h-8 w-16 rounded-md border border-slate-300 bg-white text-center text-xs font-bold disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>
                <span className="pb-1.5 text-sm font-bold text-slate-300">:</span>
                <div className="space-y-1">
                  <label
                    htmlFor={`rotation-score-b-${match.id}`}
                    className="text-[10px] text-slate-500"
                  >
                    Skor Tim B
                  </label>
                  <input
                    id={`rotation-score-b-${match.id}`}
                    type="number"
                    min={0}
                    inputMode="numeric"
                    value={draft.scoreB}
                    disabled={scoreLocked}
                    onChange={(event) => updateScore(match, "scoreB", event.target.value)}
                    className="h-8 w-16 rounded-md border border-slate-300 bg-white text-center text-xs font-bold disabled:bg-slate-100 disabled:text-slate-400"
                  />
                </div>
                {isSaved && (
                  <span className="flex flex-wrap items-center gap-1.5 pb-1.5 text-[10px] text-emerald-600">
                    <CheckCircle2 className="h-3 w-3" />
                    Nama pemain dikunci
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
                  <span className="flex items-center gap-1 pb-1.5 text-[10px] text-rose-600">
                    <AlertCircle className="h-3 w-3" />
                    {draft.error}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {scheduleLocked && canManage && (
        <p className="text-[11px] text-slate-500">
          Hanya match yang sudah disubmit yang dikunci. Match yang belum disubmit tetap bisa ditukar pemainnya, termasuk memasukkan pemain pengganti. Jumlah match tetap bisa diubah lewat tombol +1 Match atau kolom jumlah match; match tersimpan tidak pernah dihapus dan jumlah main boleh tidak rata.
        </p>
      )}

      {!canManage && (
        <p className="text-[11px] text-slate-500">
          Hanya host yang dapat mengubah komposisi pemain dan menyimpan skor pada rotasi ini.
        </p>
      )}

      {notice && (
        <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {notice}
        </p>
      )}
      {error && (
        <p className="flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}

function PlayerSelect({
  value,
  options,
  disabled,
  onChange,
}: {
  value: string;
  options: Array<{ id: string; name: string; rating: number | null }>;
  disabled: boolean;
  onChange: (nextId: string) => void;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
      aria-label={`Pemain ${value}`}
      className="h-7 w-full min-w-0 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-700 disabled:bg-slate-100 disabled:text-slate-500"
    >
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {formatPlayerName(option.name, option.rating)}
        </option>
      ))}
    </select>
  );
}