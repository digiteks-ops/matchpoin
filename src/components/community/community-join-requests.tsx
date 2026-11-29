"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PlayerName } from "@/components/players/player-name";
import { formatPlayerName } from "@/lib/players/player-name-core.mjs";
import { formatIndonesianDate } from "@/lib/utils";
import {
  ERROR_GENERIC,
  ERROR_NETWORK,
  isOffline,
  logError,
} from "@/lib/errors";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Loader2,
  UserCheck,
  UserX,
} from "lucide-react";

interface JoinRequestItem {
  id: string;
  user_id: string;
  requested_at: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  rating: number | null;
}

interface CommunityJoinRequestsProps {
  communityId: string;
  requests: JoinRequestItem[];
}

function requestName(request: JoinRequestItem): string {
  return request.full_name || request.email || "Pemain";
}

export function CommunityJoinRequests({
  communityId,
  requests,
}: CommunityJoinRequestsProps) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const decide = async (
    request: JoinRequestItem,
    action: "approve" | "reject"
  ) => {
    const name = requestName(request);
    const formatted = formatPlayerName(name, request.rating);

    if (
      action === "reject" &&
      !window.confirm(`Tolak permintaan bergabung dari ${formatted}?`)
    ) {
      return;
    }

    setError(null);
    setSuccess(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setBusyId(request.id);
    try {
      const response = await fetch(`/api/communities/${communityId}/members`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId: request.id, action }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }

      setSuccess(
        action === "approve"
          ? `${formatted} sekarang menjadi anggota komunitas.`
          : `Permintaan ${formatted} ditolak.`
      );
      router.refresh();
    } catch (err) {
      logError("community.join_request.decide.ui", err, {
        communityId,
        memberId: request.id,
        action,
      });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setBusyId(null);
    }
  };

  if (requests.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500">
        Tidak ada permintaan bergabung yang menunggu.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      <ul className="space-y-1.5">
        {requests.map((request) => {
          const name = requestName(request);
          return (
            <li
              key={request.id}
              className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-100 bg-amber-50/50 p-2.5 sm:flex-nowrap"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-matchpoin-navy text-xs font-bold text-matchpoin-tennis">
                {name.charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-slate-800">
                  <PlayerName
                    name={name}
                    rating={request.rating}
                    ratingClassName="font-medium text-[10px] text-slate-500"
                  />
                </span>
                <span className="flex items-center gap-1 text-[10px] text-slate-400">
                  <Clock className="h-3 w-3" />
                  {formatIndonesianDate(request.requested_at, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </span>
              <span className="flex shrink-0 items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="tennis"
                  disabled={busyId !== null}
                  onClick={() => void decide(request, "approve")}
                  className="gap-1 text-[11px] font-bold text-matchpoin-navy"
                >
                  {busyId === request.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserCheck className="h-3.5 w-3.5" />
                  )}
                  Terima
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyId !== null}
                  onClick={() => void decide(request, "reject")}
                  className="gap-1 text-[11px] text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  {busyId === request.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <UserX className="h-3.5 w-3.5" />
                  )}
                  Tolak
                </Button>
              </span>
            </li>
          );
        })}
      </ul>

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-rose-600">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
      {success && (
        <p className="flex items-start gap-1.5 text-xs text-emerald-600">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {success}
        </p>
      )}
    </div>
  );
}