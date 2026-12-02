"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { Loader2, Users } from "lucide-react";

export interface CommunityOption {
  id: string;
  name: string;
}

/**
 * Panel penyelenggara untuk memasang komunitas setelah pertandingan dibuat.
 * Setelah terpasang, panel "Tambah Pemain Komunitas" otomatis muncul.
 */
export function MatchCommunityAttachPanel({
  matchId,
  communities,
}: {
  matchId: string;
  communities: CommunityOption[];
}) {
  const router = useRouter();
  const [communityId, setCommunityId] = useState(communities[0]?.id ?? "");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (communities.length === 0) return null;

  const submit = async () => {
    setError(null);
    if (!communityId) {
      setError("Pilih komunitas terlebih dahulu.");
      return;
    }
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(`/api/matches/${matchId}/community`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ communityId }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      router.refresh();
    } catch (err) {
      logError("match.community.attach.panel", err, { matchId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4" /> Tambah Komunitas
        </CardTitle>
        <CardDescription className="text-xs">
          Pasang komunitas ke pertandingan ini untuk menambahkan anggotanya sebagai pemain.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-[11px] text-red-700">
            {error}
          </p>
        )}
        <div className="space-y-2">
          <Label htmlFor="matchCommunityId" className="text-xs font-semibold text-slate-700">
            Komunitas
          </Label>
          <select
            id="matchCommunityId"
            value={communityId}
            onChange={(event) => setCommunityId(event.target.value)}
            disabled={isSubmitting}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            {communities.map((community) => (
              <option key={community.id} value={community.id}>
                {community.name}
              </option>
            ))}
          </select>
        </div>
        <Button
          type="button"
          onClick={submit}
          disabled={isSubmitting || !communityId}
          className="w-full gap-1.5 text-xs"
        >
          {isSubmitting ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Users className="h-3.5 w-3.5" />
          )}
          Pasang Komunitas
        </Button>
      </CardContent>
    </Card>
  );
}