"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PlayerPicker } from "@/components/matches/player-picker";
import { formatPlayerName } from "@/lib/players/player-name-core.mjs";
import { findDuplicatePlayerId } from "@/lib/matches/lineup-core.mjs";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Plus,
  Save,
  Users,
  X,
} from "lucide-react";

const MAX_FIXED_PAIRS = 8;

interface FixedPairPlayer {
  userId: string;
  fullName: string;
  rating: number | null;
}

interface MatchFixedPairPanelProps {
  matchId: string;
  /** Peserta terkonfirmasi pertandingan ini; hanya mereka yang bisa dikunci. */
  participants: FixedPairPlayer[];
  /** Pasangan yang sudah tersimpan di metadata pertandingan. */
  initialPairs: string[][];
}

function toDraft(pairs: string[][]): Array<[string, string]> {
  return pairs.map((pair) => [pair[0] ?? "", pair[1] ?? ""]);
}

/**
 * Kartu Pasangan Tetap (Fix Partner) di halaman pertandingan setelah dibuat.
 *
 * Form yang sama dengan wizard pembuatan match, tetapi dapat dipakai host
 * kapan saja selama pendaftaran masih dibuka — berguna ketika pendaftar baru
 * dari luar komunitas diterima, lalu host menguncinya berpasangan. Pasangan
 * yang tersimpan dipakai generator rotasi Mexicano dan ditampilkan sebagai
 * lencana "Pasangan Tetap" di halaman pertandingan.
 */
export function MatchFixedPairPanel({
  matchId,
  participants,
  initialPairs,
}: MatchFixedPairPanelProps) {
  const router = useRouter();
  const [pairs, setPairs] = useState<Array<[string, string]>>(() => toDraft(initialPairs));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const players = useMemo(
    () =>
      participants.map((participant) => ({
        user_id: participant.userId,
        display_name: formatPlayerName(participant.fullName, participant.rating),
        gender: null,
      })),
    [participants]
  );

  const initialKey = useMemo(() => JSON.stringify(toDraft(initialPairs)), [initialPairs]);
  const dirty = JSON.stringify(pairs) !== initialKey;

  const addPair = () => {
    if (pairs.length >= MAX_FIXED_PAIRS) return;
    setPairs((current) => [...current, ["", ""]]);
  };

  const removePair = (index: number) => {
    setPairs((current) => current.filter((_, position) => position !== index));
  };

  const updatePair = (index: number, slot: 0 | 1, value: string) => {
    setPairs((current) =>
      current.map((pair, position) => {
        if (position !== index) return pair;
        const next: [string, string] = [pair[0], pair[1]];
        next[slot] = value;
        return next;
      })
    );
  };

  const resetPairs = () => {
    setPairs(toDraft(initialPairs));
    setError(null);
    setNotice(null);
  };

  const save = async () => {
    if (isSaving) return;
    setError(null);
    setNotice(null);

    for (const [a, b] of pairs) {
      if (!a || !b) {
        setError("Lengkapi kedua pemain pada setiap pasangan tetap.");
        return;
      }
      if (a === b) {
        setError("Pasangan tetap harus berisi dua pemain berbeda.");
        return;
      }
    }
    const duplicateId = findDuplicatePlayerId(pairs.flat());
    if (duplicateId) {
      setError("Satu pemain hanya boleh berada dalam satu pasangan tetap.");
      return;
    }
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(`/api/matches/${matchId}/fixed-pairs`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pairs }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice(json.message ?? "Pasangan tetap diperbarui.");
      router.refresh();
    } catch (err) {
      logError("match.fixed_pairs.ui", err, { matchId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          <Users className="h-3.5 w-3.5" /> Pasangan Tetap
        </p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-7 gap-1 text-[11px]"
          disabled={isSaving || pairs.length >= MAX_FIXED_PAIRS}
          onClick={addPair}
        >
          <Plus className="h-3 w-3" /> Tambah pasangan
        </Button>
      </div>

      {pairs.length === 0 ? (
        <p className="text-[11px] text-slate-500">
          Belum ada pasangan yang dikunci. Gunakan form ini ketika pendaftar baru dari luar
          komunitas sudah diterima, lalu kunci mereka berpasangan.
        </p>
      ) : (
        <div className="space-y-2">
          {pairs.map((pair, index) => {
            const lockedElsewhere = pairs
              .flatMap((entry, position) => (position === index ? [] : entry))
              .filter(Boolean);
            return (
              <div key={index} className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <PlayerPicker
                  id={`fixedPairA-${matchId}-${index}`}
                  value={pair[0]}
                  onChange={(value) => updatePair(index, 0, value)}
                  players={players}
                  disabled={isSaving}
                  placeholder="Pemain 1"
                  excludeIds={lockedElsewhere}
                />
                <PlayerPicker
                  id={`fixedPairB-${matchId}-${index}`}
                  value={pair[1]}
                  onChange={(value) => updatePair(index, 1, value)}
                  players={players}
                  disabled={isSaving}
                  placeholder="Pemain 2"
                  excludeIds={lockedElsewhere}
                />
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="h-9 w-9 shrink-0 self-center text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                  disabled={isSaving}
                  onClick={() => removePair(index)}
                  aria-label="Lepas pasangan tetap"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-2 text-[10px] leading-relaxed text-slate-500">
        Pasangan yang dikunci selalu bermain bersama pada rotasi; pemain tanpa pasangan ikut
        rotasi seperti biasa.
      </p>

      {error && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] text-rose-700">
          <AlertCircle className="mt-0.5 h-3 w-3 shrink-0" />
          {error}
        </p>
      )}
      {notice && (
        <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0" />
          {notice}
        </p>
      )}

      {(dirty || pairs.length > 0) && (
        <div className="mt-2 flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="tennis"
            className="h-8 gap-1 text-[11px] text-matchpoin-navy font-bold"
            disabled={isSaving || !dirty}
            onClick={() => void save()}
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Simpan
          </Button>
          {dirty && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 text-[11px]"
              disabled={isSaving}
              onClick={resetPairs}
            >
              Kembalikan
            </Button>
          )}
        </div>
      )}
    </div>
  );
}