"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  LogOut,
  UserPlus,
  XCircle,
} from "lucide-react";

type MembershipStatus = "none" | "pending" | "approved" | "rejected" | "host";

interface CommunityMembershipActionsProps {
  communityId: string;
  communityName: string;
  membership: MembershipStatus;
  isLoggedIn: boolean;
  invited?: boolean;
}

export function CommunityMembershipActions({
  communityId,
  communityName,
  membership: initialMembership,
  isLoggedIn,
  invited = false,
}: CommunityMembershipActionsProps) {
  const router = useRouter();
  const [membership, setMembership] = useState<MembershipStatus>(initialMembership);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const runAction = async (
    action: () => Promise<Response>,
    options: {
      successMessage: string;
      nextStatus: MembershipStatus;
      fallbackError: string;
    }
  ) => {
    setError(null);
    setSuccess(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setIsBusy(true);
    try {
      const response = await action();
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }

      setMembership(options.nextStatus);
      setSuccess(options.successMessage);
      router.refresh();
    } catch (err) {
      logError("community.membership.ui", err, { communityId });
      setError(isOffline() ? ERROR_NETWORK : options.fallbackError);
    } finally {
      setIsBusy(false);
    }
  };

  const requestJoin = () =>
    runAction(
      () =>
        fetch(`/api/communities/${communityId}/membership`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        }),
      {
        successMessage: `Permintaan bergabung ke ${communityName} terkirim. Menunggu persetujuan host.`,
        nextStatus: "pending",
        fallbackError: ERROR_GENERIC,
      }
    );

  const respondInvite = (accept: boolean) => {
    if (
      !accept &&
      !window.confirm(`Tolak undangan bergabung ke ${communityName}?`)
    ) {
      return;
    }
    return runAction(
      () =>
        fetch(`/api/communities/${communityId}/membership`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: accept ? "accept" : "decline" }),
        }),
      {
        successMessage: accept
          ? `Undangan diterima. Anda sekarang anggota ${communityName}.`
          : `Undangan bergabung ke ${communityName} ditolak.`,
        nextStatus: accept ? "approved" : "none",
        fallbackError: accept
          ? "Gagal menerima undangan. Coba lagi."
          : "Gagal menolak undangan. Coba lagi.",
      }
    );
  };

  const cancelRequest = () => {
    if (!window.confirm("Batalkan permintaan bergabung ini?")) return;
    return runAction(
      () =>
        fetch(`/api/communities/${communityId}/membership?action=cancel`, {
          method: "DELETE",
        }),
      {
        successMessage: "Permintaan bergabung dibatalkan.",
        nextStatus: "none",
        fallbackError: ERROR_GENERIC,
      }
    );
  };

  const leaveCommunity = () => {
    if (!window.confirm(`Keluar dari ${communityName}?`)) return;
    return runAction(
      () =>
        fetch(`/api/communities/${communityId}/membership?action=leave`, {
          method: "DELETE",
        }),
      {
        successMessage: "Anda telah keluar dari komunitas.",
        nextStatus: "none",
        fallbackError: ERROR_GENERIC,
      }
    );
  };

  return (
    <div className="space-y-2">
      {!isLoggedIn ? (
        <Link href={`/login?redirectTo=/communities/${communityId}`}>
          <Button
            variant="tennis"
            className="w-full gap-1.5 text-xs font-bold text-matchpoin-navy sm:w-auto"
          >
            <UserPlus className="h-4 w-4" />
            Masuk untuk Request Join
          </Button>
        </Link>
      ) : membership === "host" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="tennis">Host Komunitas</Badge>
          <Link href="/host">
            <Button variant="outline" size="sm" className="text-xs">
              Kelola Komunitas
            </Button>
          </Link>
        </div>
      ) : membership === "approved" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="success" className="gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" />
            Anggota
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={() => void leaveCommunity()}
            className="gap-1 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
          >
            {isBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LogOut className="h-3.5 w-3.5" />
            )}
            Keluar
          </Button>
        </div>
      ) : membership === "pending" ? (
        invited ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="tennis" className="gap-1">
              <Clock className="h-3.5 w-3.5" />
              Undangan Bergabung
            </Badge>
            <Button
              type="button"
              variant="tennis"
              size="sm"
              disabled={isBusy}
              onClick={() => void respondInvite(true)}
              className="gap-1 text-xs font-bold text-matchpoin-navy"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5" />
              )}
              Terima
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isBusy}
              onClick={() => void respondInvite(false)}
              className="gap-1 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              Tolak
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1">
              <Clock className="h-3.5 w-3.5" />
              Menunggu Persetujuan
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={() => void cancelRequest()}
              className="gap-1 text-xs text-slate-600"
            >
              {isBusy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
              Batalkan
            </Button>
          </div>
        )
      ) : (
        <div className="space-y-1.5">
          {membership === "rejected" && (
            <p className="flex items-start gap-1.5 text-[11px] text-rose-600">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Permintaan sebelumnya ditolak. Anda dapat mengajukan lagi.
            </p>
          )}
          <Button
            type="button"
            variant="tennis"
            disabled={isBusy}
            onClick={() => void requestJoin()}
            className="gap-1.5 text-xs font-bold text-matchpoin-navy"
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <UserPlus className="h-4 w-4" />
            )}
            Request Join
          </Button>
        </div>
      )}

      {error && (
        <p className="flex items-start gap-1.5 text-[11px] text-rose-600">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
      {success && (
        <p className="flex items-start gap-1.5 text-[11px] text-emerald-600">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {success}
        </p>
      )}
    </div>
  );
}