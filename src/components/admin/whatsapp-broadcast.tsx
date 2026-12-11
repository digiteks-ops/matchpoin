"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ERROR_GENERIC, logError } from "@/lib/errors";
import { Loader2, Megaphone, Send, Users, AlertTriangle, CheckCircle2 } from "lucide-react";

interface BroadcastCommunity {
  id: string;
  name: string;
  memberCount: number;
}

interface BroadcastRecipient {
  userId: string;
  name: string;
  phoneMasked: string | null;
  rating: number | null;
  communityName: string | null;
  eligible: boolean;
  reason: string | null;
}

interface PreviewResponse {
  success?: boolean;
  message?: string;
  mode?: "all" | "communities";
  recipients?: BroadcastRecipient[];
  eligibleCount?: number;
  skippedCount?: number;
  estimatedHours?: number;
  remainingGlobalQuota?: number;
}

interface SendResponse extends PreviewResponse {
  queued?: number;
  failedToQueue?: number;
  gatewayActive?: boolean;
}

const MODE_LABEL: Record<string, string> = {
  all: "Seluruh user MATCHPOIN",
  communities: "Komunitas tertentu",
};

const SKIP_REASON_LABEL: Record<string, string> = {
  "nomor-tidak-ada": "Tanpa nomor WhatsApp",
  "opt-out": "Berhenti berlangganan (opt-out)",
  "rating-di-luar-rentang": "Di luar rentang rating",
};

const TEMPLATE_EXAMPLE =
  "Halo {nama}, ada turnamen baru di MATCHPOIN untuk komunitas {komunitas}. Cek detail di {situs}.";

/**
 * Broadcast WhatsApp khusus Super Admin. Tiga pilihan penerima:
 *   1. seluruh user, 2. komunitas tertentu, dengan filter rentang MPR opsional.
 * Pesan dicicil oleh antrean (60/jam) sehingga kampanye besar tidak memblokir nomor.
 */
export function WhatsappBroadcast({ canBroadcast }: { canBroadcast: boolean }) {
  const [mode, setMode] = useState<"all" | "communities">("all");
  const [communities, setCommunities] = useState<BroadcastCommunity[]>([]);
  const [selectedCommunityIds, setSelectedCommunityIds] = useState<string[]>([]);
  const [ratingMin, setRatingMin] = useState("");
  const [ratingMax, setRatingMax] = useState("");
  const [message, setMessage] = useState("");
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCommunities = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/whatsapp/broadcast/preview", {
        headers: { Accept: "application/json" },
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        communities?: BroadcastCommunity[];
      };
      if (response.ok && json.success) setCommunities(json.communities ?? []);
    } catch (err) {
      logError("admin.whatsapp.broadcast.communities.ui", err);
    }
  }, []);

  useEffect(() => {
    if (canBroadcast) loadCommunities();
  }, [canBroadcast, loadCommunities]);

  const payload = useMemo(
    () => ({
      mode,
      message,
      communityIds: mode === "communities" ? selectedCommunityIds : [],
      ratingMin: ratingMin.trim() === "" ? null : ratingMin,
      ratingMax: ratingMax.trim() === "" ? null : ratingMax,
    }),
    [mode, message, selectedCommunityIds, ratingMin, ratingMax]
  );

  const toggleCommunity = (id: string) => {
    setPreview(null);
    setSelectedCommunityIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
  };

  const runPreview = async () => {
    setError(null);
    setNotice(null);
    setIsPreviewing(true);
    try {
      const response = await fetch("/api/admin/whatsapp/broadcast/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await response.json().catch(() => ({}))) as PreviewResponse;
      if (!response.ok || !json.success) throw new Error(json.message || ERROR_GENERIC);
      setPreview(json);
    } catch (err) {
      logError("admin.whatsapp.broadcast.preview.ui", err);
      setError(err instanceof Error ? err.message : ERROR_GENERIC);
    } finally {
      setIsPreviewing(false);
    }
  };

  /**
   * Picu pengiriman antrean. Broadcast bisa berisi ratusan pesan, jadi kita
   * mencicil beberapa putaran (maks 3) lalu berhenti agar admin tidak menunggu
   * lama; sisanya dilanjutkan tombol "Proses antrean" milik kartu status.
   */
  const driveQueue = async () => {
    for (let round = 0; round < 3; round += 1) {
      try {
        const response = await fetch("/api/whatsapp/process", { method: "POST" });
        const json = (await response.json().catch(() => ({}))) as { remaining?: number };
        if (!response.ok || (json.remaining ?? 0) <= 0) break;
      } catch (err) {
        logError("admin.whatsapp.broadcast.process.ui", err);
        break;
      }
    }
  };

  const sendBroadcast = async () => {
    setError(null);
    setNotice(null);
    setIsSending(true);
    try {
      const response = await fetch("/api/admin/whatsapp/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await response.json().catch(() => ({}))) as SendResponse;
      if (!response.ok || !json.success) throw new Error(json.message || ERROR_GENERIC);
      setNotice(json.message ?? "Broadcast masuk antrean.");
      setPreview(json);
      if (json.gatewayActive && (json.queued ?? 0) > 0) {
        await driveQueue();
        setNotice(
          `${json.queued} pesan broadcast diantrekan. Pengiriman dicicil otomatis; cek kartu "Antrean pesan" untuk sisa pesan.`
        );
      }
    } catch (err) {
      logError("admin.whatsapp.broadcast.send.ui", err);
      setError(err instanceof Error ? err.message : ERROR_GENERIC);
    } finally {
      setIsSending(false);
    }
  };

  if (!canBroadcast) {
    return (
      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="h-4 w-4 text-matchpoin-tennis" />
            Broadcast WhatsApp
          </CardTitle>
          <CardDescription className="text-xs">
            Broadcast hanya dapat dilakukan oleh Super Admin.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const eligibleCount = preview?.eligibleCount ?? 0;
  const skippedCount = preview?.skippedCount ?? 0;
  const skipped = (preview?.recipients ?? []).filter((recipient) => !recipient.eligible);
  const canSend =
    Boolean(message.trim()) &&
    (mode === "all" || selectedCommunityIds.length > 0) &&
    eligibleCount > 0 &&
    !isSending;

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="h-4 w-4 text-matchpoin-tennis" />
          Broadcast WhatsApp
        </CardTitle>
        <CardDescription className="text-xs">
          Kirim pengumuman ke seluruh user atau anggota komunitas tertentu. Pengiriman
          dicicil otomatis (maksimal 60 pesan/jam) agar nomor tidak diblokir.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label className="text-xs">Pilih penerima</Label>
          <div className="grid gap-2 sm:grid-cols-2">
            {(["all", "communities"] as const).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => {
                  setMode(option);
                  setPreview(null);
                }}
                className={`flex items-center justify-between rounded-lg border p-3 text-left text-xs transition-colors ${
                  mode === option
                    ? "border-matchpoin-tennis bg-matchpoin-tennis/10 text-matchpoin-navy"
                    : "border-slate-200 hover:bg-slate-50"
                }`}
              >
                <span className="font-semibold">{MODE_LABEL[option]}</span>
                {mode === option && <CheckCircle2 className="h-4 w-4" />}
              </button>
            ))}
          </div>
        </div>

        {mode === "communities" && (
          <div className="space-y-2">
            <Label className="text-xs">Komunitas</Label>
            {communities.length === 0 ? (
              <p className="text-xs text-slate-500">Belum ada komunitas.</p>
            ) : (
              <div className="max-h-52 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-2">
                {communities.map((community) => (
                  <label
                    key={community.id}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-slate-50"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedCommunityIds.includes(community.id)}
                        onChange={() => toggleCommunity(community.id)}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                      <span className="truncate font-medium text-slate-800">{community.name}</span>
                    </span>
                    <span className="shrink-0 text-slate-400">{community.memberCount} anggota</span>
                  </label>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="broadcast-rating-min" className="text-xs">
              Rating MPR minimum (opsional)
            </Label>
            <Input
              id="broadcast-rating-min"
              value={ratingMin}
              onChange={(event) => setRatingMin(event.target.value.replace(/[^0-9]/g, ""))}
              placeholder="mis. 1200"
              inputMode="numeric"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="broadcast-rating-max" className="text-xs">
              Rating MPR maksimum (opsional)
            </Label>
            <Input
              id="broadcast-rating-max"
              value={ratingMax}
              onChange={(event) => setRatingMax(event.target.value.replace(/[^0-9]/g, ""))}
              placeholder="mis. 2000"
              inputMode="numeric"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="broadcast-message" className="text-xs">
            Pesan broadcast
          </Label>
          <Textarea
            id="broadcast-message"
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              setPreview(null);
            }}
            placeholder={TEMPLATE_EXAMPLE}
            rows={4}
            maxLength={1000}
          />
          <p className="text-[10px] text-slate-400">
            Variabel: <code>{"{nama}"}</code>, <code>{"{komunitas}"}</code>,{" "}
            <code>{"{situs}"}</code>. Footer &quot;Balas BERHENTI&quot; ditambahkan otomatis.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={runPreview} disabled={isPreviewing}>
            {isPreviewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Users className="h-3.5 w-3.5" />
            )}
            Pratinjau penerima
          </Button>
          <Button size="sm" className="gap-1.5 text-xs" onClick={sendBroadcast} disabled={!canSend}>
            {isSending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            Kirim broadcast
          </Button>
        </div>

        {preview && (
          <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-3 font-semibold text-slate-800">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                {eligibleCount} siap dikirim
              </span>
              <span className="flex items-center gap-1.5 text-slate-500">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-500" />
                {skippedCount} dilewati
              </span>
              {typeof preview.estimatedHours === "number" && preview.estimatedHours > 0 && (
                <span className="text-slate-500">
                  ≈ {preview.estimatedHours} jam (dicicil 60/jam)
                </span>
              )}
            </div>
            {skipped.length > 0 && (
              <ul className="max-h-32 space-y-1 overflow-y-auto text-[11px] text-slate-500">
                {skipped.slice(0, 50).map((recipient) => (
                  <li key={recipient.userId} className="flex justify-between gap-2">
                    <span className="truncate">{recipient.name}</span>
                    <span className="shrink-0">
                      {SKIP_REASON_LABEL[recipient.reason ?? ""] ?? recipient.reason ?? "dilewati"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {notice && (
          <p className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5" /> {notice}
          </p>
        )}
        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">{error}</p>
        )}
      </CardContent>
    </Card>
  );
}
