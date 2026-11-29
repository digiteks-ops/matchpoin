"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Check, Loader2, X } from "lucide-react";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";

export function InvitationResponse({
  invitationId,
  matchId,
}: {
  invitationId: string;
  matchId: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"accept" | "decline" | null>(null);

  const respond = async (action: "accept" | "decline") => {
    setError(null);
    setMessage(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }
    setBusy(action);
    try {
      const response = await fetch(`/api/invitations/${invitationId}/respond`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setMessage(json.message ?? (action === "accept" ? "Undangan diterima." : "Undangan ditolak."));
      setDone(action);
      router.refresh();
    } catch (err) {
      logError("invitation.respond.ui", err, { invitationId, action });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setBusy(null);
    }
  };

  if (done) {
    return (
      <div className="space-y-3">
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          {message}
        </p>
        <Link
          href={`/matches/${matchId}`}
          className="inline-flex text-xs font-semibold text-matchpoin-navy hover:underline"
        >
          Lihat pertandingan
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Button
          type="button"
          onClick={() => respond("accept")}
          disabled={busy !== null}
          className="flex-1 gap-1.5 text-xs"
        >
          {busy === "accept" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Check className="h-3.5 w-3.5" />
          )}
          Terima Undangan
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => respond("decline")}
          disabled={busy !== null}
          className="flex-1 gap-1.5 text-xs"
        >
          {busy === "decline" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <X className="h-3.5 w-3.5" />
          )}
          Tolak
        </Button>
      </div>
      {error && <p className="text-xs text-rose-600">{error}</p>}
    </div>
  );
}
