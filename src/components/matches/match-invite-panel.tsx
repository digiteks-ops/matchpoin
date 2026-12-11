"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ERROR_GENERIC, logError } from "@/lib/errors";
import { formatRatingValue } from "@/lib/players/player-name-core.mjs";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  Users,
} from "lucide-react";

interface Candidate {
  userId: string;
  displayName: string;
  rating: number;
}

interface PreviewResponse {
  success?: boolean;
  targetRating: number;
  minRating: number;
  maxRating: number;
  total: number;
  candidates: Candidate[];
  skipped: {
    noPhone: number;
    optOut: number;
    alreadyInvited: number;
    alreadyParticipant: number;
  };
  message?: string;
}

interface InvitationRow {
  id: string;
  userId: string;
  displayName: string;
  rating: number | null;
  status: "queued" | "sent" | "failed" | "accepted" | "declined" | "expired";
  maskedPhone: string | null;
  queuedAt: string;
  sentAt: string | null;
  respondedAt: string | null;
}

interface ProcessResponse {
  success?: boolean;
  enabled?: boolean;
  provider?: "gowa" | "legacy" | "wame";
  sent?: number;
  failed?: number;
  remaining?: number;
}

const STATUS_LABEL: Record<InvitationRow["status"], string> = {
  queued: "Antre",
  sent: "Terkirim",
  failed: "Gagal",
  accepted: "Diterima",
  declined: "Ditolak",
  expired: "Kedaluwarsa",
};

const STATUS_VARIANT: Record<
  InvitationRow["status"],
  "default" | "secondary" | "destructive" | "tennis" | "outline"
> = {
  queued: "secondary",
  sent: "tennis",
  failed: "destructive",
  accepted: "default",
  declined: "outline",
  expired: "outline",
};

function formatDate(value: string | null): string {
  if (!value) return "-";
  return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short" }).format(
    new Date(value)
  );
}

export function MatchInvitePanel({
  matchId,
  communityId,
}: {
  matchId: string;
  communityId: string | null;
}) {
  const [minRating, setMinRating] = useState("");
  const [maxRating, setMaxRating] = useState("");
  const [communityOnly, setCommunityOnly] = useState(false);
  const [preview, setPreview] = useState<PreviewResponse | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [invitations, setInvitations] = useState<InvitationRow[]>([]);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isAutoSending, setIsAutoSending] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [gatewayActive, setGatewayActive] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadInvitations = useCallback(async () => {
    try {
      const response = await fetch(`/api/matches/${matchId}/invitations`, { cache: "no-store" });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        invitations?: InvitationRow[];
        provider?: "gowa" | "legacy" | "wame";
        message?: string;
      };
      if (!response.ok || !json.success) return;
      setInvitations(json.invitations ?? []);
      // Agar tautan wa.me tetap tampil setelah halaman dimuat ulang saat
      // gateway WhatsApp nonaktif.
      if (json.provider) setGatewayActive(json.provider !== "wame");
    } catch (err) {
      logError("invite.panel.list", err, { matchId });
    }
  }, [matchId]);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations]);

  const runPreview = async () => {
    const min = Number(minRating);
    const max = Number(maxRating);
    if (!minRating.trim() || !maxRating.trim()) {
      setError("Isi Minimal Rating dan Maksimal Rating.");
      return;
    }
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      setError("Rentang rating tidak valid: Minimal harus lebih kecil atau sama dengan Maksimal.");
      return;
    }
    setError(null);
    setNotice(null);
    setIsPreviewing(true);
    try {
      const response = await fetch(`/api/matches/${matchId}/invitations/preview`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minRating: min, maxRating: max, communityOnly }),
      });
      const json = (await response.json().catch(() => ({}))) as PreviewResponse;
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        setPreview(null);
        return;
      }
      setPreview(json);
      setSelected(new Set(json.candidates.map((candidate) => candidate.userId)));
    } catch (err) {
      logError("invite.panel.preview", err, { matchId });
      setError(ERROR_GENERIC);
    } finally {
      setIsPreviewing(false);
    }
  };

  const toggle = (userId: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const driveQueue = async (initialQueued: number) => {
    let remaining = initialQueued;
    let total = initialQueued;
    let rounds = 0;
    while (remaining > 0 && rounds < 30) {
      rounds += 1;
      const response = await fetch("/api/whatsapp/process", { method: "POST" });
      const json = (await response.json().catch(() => ({}))) as ProcessResponse;
      if (!json.success || json.enabled === false) {
        setGatewayActive(false);
        setProgress(null);
        return;
      }
      setGatewayActive(true);
      remaining = json.remaining ?? 0;
      total = Math.max(total, remaining);
      const done = Math.max(0, total - remaining);
      setProgress(`Mengirim ${done}/${total}...`);
      if (json.remaining === undefined) break;
    }
    setProgress(null);
  };

  const send = async () => {
    if (!preview) return;
    const selectedIds = Array.from(selected);
    if (selectedIds.length === 0) {
      setError("Pilih minimal satu pemain.");
      return;
    }
    setError(null);
    setNotice(null);
    setIsSending(true);
    try {
      const response = await fetch(`/api/matches/${matchId}/invitations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minRating: preview.minRating,
          maxRating: preview.maxRating,
          selectedUserIds: selectedIds,
          communityOnly,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        created?: number;
        queued?: number;
        failed?: number;
        provider?: "gowa" | "legacy" | "wame";
        invitations?: InvitationRow[];
      };
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice(json.message ?? "Undangan dibuat.");
      if (json.invitations) setInvitations(json.invitations);
      if (json.provider) setGatewayActive(json.provider !== "wame");
      if ((json.queued ?? 0) > 0 && json.provider !== "wame") {
        setProgress("Mengirim 0/" + String(json.queued) + "...");
        await driveQueue(json.queued ?? 0);
      }
      await loadInvitations();
    } catch (err) {
      logError("invite.panel.send", err, { matchId });
      setError(ERROR_GENERIC);
    } finally {
      setIsSending(false);
    }
  };

  // Undangan 1 klik: server memilih sendiri pemain yang MPR-nya sesuai
  // rentang yang diisi saat pertandingan dibuat, lalu mengirim semuanya.
  const sendAuto = async () => {
    setError(null);
    setNotice(null);
    setIsAutoSending(true);
    try {
      const autoMin = Number(minRating);
      const autoMax = Number(maxRating);
      const hasRange =
        minRating.trim() !== "" &&
        maxRating.trim() !== "" &&
        Number.isFinite(autoMin) &&
        Number.isFinite(autoMax) &&
        autoMin <= autoMax;
      const response = await fetch(`/api/matches/${matchId}/invitations/auto`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(hasRange ? { minRating: autoMin, maxRating: autoMax } : {}),
      });
      const json = (await response.json().catch(() => ({}))) as {
        message?: string;
        queued?: number;
      };
      if (!response.ok) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice(json.message ?? "Undangan otomatis dibuat.");
      await loadInvitations();
      if ((json.queued ?? 0) > 0) {
        await driveQueue(json.queued ?? 0);
      }
    } catch (err) {
      logError("invite.panel.auto", err, { matchId });
      setError(ERROR_GENERIC);
    } finally {
      setIsAutoSending(false);
    }
  };

  const retry = async (invitationId: string) => {
    setError(null);
    try {
      const response = await fetch(`/api/matches/${matchId}/invitations/retry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitationId }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
        invitations?: InvitationRow[];
      };
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      if (json.invitations) setInvitations(json.invitations);
      await driveQueue(1);
      await loadInvitations();
    } catch (err) {
      logError("invite.panel.retry", err, { matchId });
      setError(ERROR_GENERIC);
    }
  };

  const selectedCount = selected.size;

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Users className="h-4 w-4 text-matchpoin-tennis" />
          Undang Pemain
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2 rounded-lg border border-matchpoin-tennis/40 bg-matchpoin-tennis/5 p-3">
          <Button
            type="button"
            onClick={sendAuto}
            disabled={isAutoSending || isSending}
            className="w-full gap-1.5 text-xs"
          >
            {isAutoSending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Send className="h-3.5 w-3.5" />
            )}
            {isAutoSending ? "Mengundang..." : "Undang Sekarang (1 Klik)"}
          </Button>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="space-y-1.5 sm:w-36">
            <Label htmlFor="invite-min-rating" className="text-xs">
              Minimal Rating (MPR)
            </Label>
            <Input
              id="invite-min-rating"
              value={minRating}
              onChange={(event) => setMinRating(event.target.value)}
              inputMode="numeric"
              placeholder="0"
            />
          </div>
          <div className="space-y-1.5 sm:w-36">
            <Label htmlFor="invite-max-rating" className="text-xs">
              Maksimal Rating (MPR)
            </Label>
            <Input
              id="invite-max-rating"
              value={maxRating}
              onChange={(event) => setMaxRating(event.target.value)}
              inputMode="numeric"
              placeholder="4999"
            />
          </div>
          {communityId && (
            <label className="flex items-center gap-2 text-xs text-slate-600 sm:pb-2">
              <input
                type="checkbox"
                checked={communityOnly}
                onChange={(event) => setCommunityOnly(event.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Hanya anggota komunitas saya
            </label>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={runPreview}
            disabled={isPreviewing || !minRating.trim() || !maxRating.trim()}
            className="gap-1.5 text-xs sm:ml-auto"
          >
            {isPreviewing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Pratinjau
          </Button>
        </div>

        {error && (
          <p className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
          </p>
        )}
        {notice && (
          <p className="flex items-start gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-xs text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {notice}
          </p>
        )}
        {progress && (
          <p className="flex items-center gap-2 text-xs text-slate-600">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> {progress}
          </p>
        )}

        {preview && (
          <div className="space-y-3">
            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              <p className="font-semibold text-slate-800">
                Rentang MPR {formatRatingValue(preview.minRating) ?? preview.minRating}–{formatRatingValue(preview.maxRating) ?? preview.maxRating} · {preview.total} kandidat
              </p>
              <p className="mt-1">
                Dilewati: {preview.skipped.noPhone} tanpa nomor, {preview.skipped.optOut} opt-out,{" "}
                {preview.skipped.alreadyInvited} sudah diundang,{" "}
                {preview.skipped.alreadyParticipant} sudah peserta.
              </p>
            </div>

            {preview.candidates.length === 0 ? (
              <p className="text-xs text-slate-500">
                Tidak ada kandidat pada rentang ini. Coba rentang rating lain.
              </p>
            ) : (
              <>
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-100 p-2">
                  {preview.candidates.map((candidate) => (
                    <label
                      key={candidate.userId}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(candidate.userId)}
                        onChange={() => toggle(candidate.userId)}
                        className="h-4 w-4 rounded border-slate-300"
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-800">
                        {candidate.displayName}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        MPR {formatRatingValue(candidate.rating) ?? "—"}
                      </span>
                    </label>
                  ))}
                </div>
                <Button
                  type="button"
                  onClick={send}
                  disabled={isSending || selectedCount === 0}
                  className="w-full gap-1.5 text-xs"
                >
                  {isSending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  Kirim Undangan ({selectedCount})
                </Button>
                {gatewayActive === false && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
                    Gateway WhatsApp belum aktif, jadi undangan tidak terkirim otomatis.
                    Undangan tetap muncul di inbox pemain. Kirim manual lewat tombol
                    WhatsApp di daftar status di bawah.
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {invitations.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Status Undangan
              </h4>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={loadInvitations}
                className="h-7 gap-1 px-2 text-[11px]"
              >
                <RefreshCw className="h-3 w-3" /> Muat ulang
              </Button>
            </div>
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-100">
              {invitations.map((invitation) => (
                <div
                  key={invitation.id}
                  className="flex flex-col gap-2 p-2.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-800">
                      {invitation.displayName}
                      {invitation.rating !== null && (
                        <span className="ml-1.5 font-mono text-[10px] font-normal text-slate-500">
                          MPR {formatRatingValue(invitation.rating) ?? "—"}
                        </span>
                      )}
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Antre {formatDate(invitation.queuedAt)}
                      {invitation.sentAt ? ` · Terkirim ${formatDate(invitation.sentAt)}` : ""}
                      {invitation.respondedAt
                        ? ` · Dijawab ${formatDate(invitation.respondedAt)}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant={STATUS_VARIANT[invitation.status]} className="text-[10px]">
                      {STATUS_LABEL[invitation.status]}
                    </Badge>
                    {invitation.status === "failed" && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2 text-[10px]"
                        onClick={() => retry(invitation.id)}
                      >
                        Coba lagi
                      </Button>
                    )}
                    {invitation.status === "failed" ||
                    (gatewayActive === false && invitation.status === "queued") ? (
                      <a
                        href={`/api/matches/${matchId}/invitations/${invitation.id}/wa`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-7 items-center rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[10px] font-semibold text-emerald-700"
                      >
                        WhatsApp
                      </a>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
