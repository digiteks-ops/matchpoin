"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { Loader2, UserPlus, Users } from "lucide-react";

interface CommunityPlayer {
  userId: string;
  fullName: string;
  rating: number;
  eligible: boolean;
  reason: string | null;
}

interface ListResponse {
  success?: boolean;
  availableSlots?: number;
  players?: CommunityPlayer[];
  message?: string;
}

/**
 * Panel khusus penyelenggara Open Match: menambahkan anggota komunitas
 * pertandingan langsung sebagai pemain. Daftar hanya berisi anggota komunitas
 * yang belum terdaftar; pemain di luar rentang MPR/gender dinonaktifkan.
 */
export function MatchCommunityAddPanel({
  matchId,
  availableSlots,
}: {
  matchId: string;
  availableSlots: number;
}) {
  const router = useRouter();
  const [players, setPlayers] = useState<CommunityPlayer[]>([]);
  const [slots, setSlots] = useState(availableSlots);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await fetch(`/api/matches/${matchId}/community-players`, {
        cache: "no-store",
      });
      const json = (await response.json().catch(() => ({}))) as ListResponse;
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        setPlayers([]);
        return;
      }
      setPlayers(json.players ?? []);
      setSlots(json.availableSlots ?? 0);
      setSelected(new Set());
    } catch (err) {
      logError("match.community.panel.list", err, { matchId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setIsLoading(false);
    }
  }, [matchId]);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = (userId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else if (next.size < slots) next.add(userId);
      return next;
    });
  };

  const submit = async () => {
    setError(null);
    setNotice(null);
    if (selected.size === 0) {
      setError("Pilih minimal satu pemain komunitas.");
      return;
    }
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`/api/matches/${matchId}/community-players`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userIds: Array.from(selected) }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        added?: number;
      };
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice(json.message ?? "Pemain komunitas ditambahkan.");
      await load();
      router.refresh();
    } catch (err) {
      logError("match.community.panel.add", err, { matchId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <Card className="border-slate-200">
        <CardContent className="flex items-center gap-2 py-4 text-xs text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Memuat anggota komunitas…
        </CardContent>
      </Card>
    );
  }

  // Tidak ada anggota yang bisa ditambahkan: jangan tampilkan panel kosong.
  if (players.length === 0 && !error) return null;

  const eligibleCount = players.filter((player) => player.eligible).length;

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4" /> Tambah Pemain Komunitas
        </CardTitle>
        <CardDescription className="text-xs">
          Hanya anggota komunitas pertandingan ini yang dapat ditambahkan. Tersisa{" "}
          {slots} slot.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-700">
            {notice}
          </p>
        )}

        {players.length === 0 ? (
          <p className="text-xs text-slate-500">
            Semua anggota komunitas sudah terdaftar di pertandingan ini.
          </p>
        ) : (
          <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-100 p-1">
            {players.map((player) => {
              const checked = selected.has(player.userId);
              const disabled =
                !player.eligible || slots <= 0 || (!checked && selected.size >= slots);
              return (
                <label
                  key={player.userId}
                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-xs ${
                    disabled && !checked ? "opacity-60" : "cursor-pointer hover:bg-slate-50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggle(player.userId)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                    {player.fullName}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">MPR {player.rating}</span>
                  {player.reason && (
                    <Badge variant="outline" className="text-[9px]">
                      {player.reason}
                    </Badge>
                  )}
                </label>
              );
            })}
          </div>
        )}

        <Button
          type="button"
          onClick={submit}
          disabled={isSubmitting || selected.size === 0 || slots <= 0}
          className="w-full gap-1.5 text-xs"
        >
          {isSubmitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <UserPlus className="h-3.5 w-3.5" />
          )}
          Tambahkan Pemain ({selected.size})
        </Button>
        {slots <= 0 && (
          <p className="text-[11px] text-slate-500">Slot pertandingan sudah penuh.</p>
        )}
        {slots > 0 && eligibleCount === 0 && players.length > 0 && (
          <p className="text-[11px] text-slate-500">
            Tidak ada anggota yang memenuhi rentang MPR/gender pertandingan.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
