"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, CheckCircle2, Loader2, ShieldAlert, Trophy } from "lucide-react";
import { formatIndonesianDate } from "@/lib/utils";
import type {
  AdminReviewQueue,
  RatingJumpFlag,
  ReviewMatch,
  SuspiciousPair,
} from "@/lib/services/admin-review-service";

type AdminAction = "confirm" | "void" | "change_winner";

interface ActionPanel {
  matchId: string;
  action: AdminAction;
}

interface ActionDraft {
  reason: string;
  team1Score: string;
  team2Score: string;
}

const ACTION_LABEL: Record<AdminAction, string> = {
  confirm: "Konfirmasi Hasil",
  void: "Batalkan (Void)",
  change_winner: "Ganti Pemenang",
};

function emptyDraft(match: ReviewMatch): ActionDraft {
  return {
    reason: "",
    team1Score: match.team1Score !== null ? String(match.team1Score) : "",
    team2Score: match.team2Score !== null ? String(match.team2Score) : "",
  };
}

function teamLabel(match: ReviewMatch, team: 1 | 2): string {
  const members = match.participants.filter((participant) =>
    team === 1
      ? participant.team === 1 || participant.isOrganizer
      : participant.team === 2 && !participant.isOrganizer
  );
  if (members.length === 0) return team === 1 ? "Tim 1" : "Tim 2";
  return members.map((member) => member.name).join(" & ");
}

function MatchCard({
  match,
  busy,
  onAction,
}: {
  match: ReviewMatch;
  busy: boolean;
  onAction: (match: ReviewMatch, action: AdminAction, draft: ActionDraft) => Promise<void>;
}) {
  const [panel, setPanel] = useState<ActionPanel | null>(null);
  const [draft, setDraft] = useState<ActionDraft>(() => emptyDraft(match));
  const [error, setError] = useState<string | null>(null);

  const open = (action: AdminAction) => {
    setPanel({ matchId: match.id, action });
    setDraft(emptyDraft(match));
    setError(null);
  };

  const submit = async () => {
    if (!panel) return;
    if (panel.action === "void" && !draft.reason.trim()) {
      setError("Alasan pembatalan wajib diisi.");
      return;
    }
    if (panel.action === "change_winner") {
      const t1 = Number(draft.team1Score);
      const t2 = Number(draft.team2Score);
      if (!Number.isInteger(t1) || !Number.isInteger(t2) || t1 < 0 || t2 < 0 || t1 === t2) {
        setError("Skor baru wajib diisi dan tidak boleh seri.");
        return;
      }
    }
    setError(null);
    await onAction(match, panel.action, draft);
    setPanel(null);
  };

  return (
    <Card className="border-slate-200">
      <CardHeader className="space-y-2 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle className="truncate text-base text-slate-900">{match.title}</CardTitle>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {formatIndonesianDate(match.matchDate, {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}{" "}
              · {match.startTime.slice(0, 5)} WITA · {match.category}
            </p>
          </div>
          <Badge
            variant={match.resultStatus === "confirmed" ? "success" : "destructive"}
            className="text-[10px]"
          >
            {match.resultStatus === "confirmed" ? "Terkonfirmasi" : "Disanggah"}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-3 text-xs text-slate-600">
        <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
          <p className="font-semibold text-slate-800">
            {teamLabel(match, 1)} vs {teamLabel(match, 2)}
          </p>
          <p className="mt-1 font-heading text-lg font-extrabold text-matchpoin-navy">
            {match.team1Score ?? "-"} – {match.team2Score ?? "-"}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            Pemenang: Tim {match.winnerTeam ?? "-"}
            {match.submittedByName ? ` · Dikirim oleh ${match.submittedByName}` : ""}
          </p>
        </div>

        {match.disputeReason && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900">
            <strong>Alasan sanggahan:</strong> {match.disputeReason}
          </div>
        )}
        {match.resolutionReason && (
          <p className="text-[11px] text-slate-500">
            <strong>Catatan terakhir:</strong> {match.resolutionReason}
          </p>
        )}

        {!panel ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="tennis"
              className="text-matchpoin-navy font-bold"
              disabled={busy}
              onClick={() => open("confirm")}
            >
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
              Konfirmasi
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => open("change_winner")}>
              <Trophy className="mr-1.5 h-3.5 w-3.5" />
              Ganti Pemenang
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="border-rose-200 text-rose-700"
              disabled={busy}
              onClick={() => open("void")}
            >
              <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
              Void
            </Button>
          </div>
        ) : (
          <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3">
            <p className="text-xs font-bold text-slate-800">{ACTION_LABEL[panel.action]}</p>

            {panel.action === "change_winner" && (
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor={`t1-${match.id}`} className="text-[11px]">
                    Skor Tim 1
                  </Label>
                  <Input
                    id={`t1-${match.id}`}
                    type="number"
                    min={0}
                    value={draft.team1Score}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, team1Score: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`t2-${match.id}`} className="text-[11px]">
                    Skor Tim 2
                  </Label>
                  <Input
                    id={`t2-${match.id}`}
                    type="number"
                    min={0}
                    value={draft.team2Score}
                    onChange={(event) =>
                      setDraft((current) => ({ ...current, team2Score: event.target.value }))
                    }
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor={`reason-${match.id}`} className="text-[11px]">
                {panel.action === "confirm" ? "Catatan (opsional)" : "Alasan (wajib)"}
              </Label>
              <Textarea
                id={`reason-${match.id}`}
                rows={2}
                value={draft.reason}
                onChange={(event) =>
                  setDraft((current) => ({ ...current, reason: event.target.value }))
                }
                placeholder="Contoh: foto bukti tidak sesuai ketentuan"
              />
            </div>

            {error && <p className="text-[11px] text-rose-600">{error}</p>}

            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => setPanel(null)}
              >
                Batal
              </Button>
              <Button
                size="sm"
                variant="tennis"
                className="text-matchpoin-navy font-bold"
                disabled={busy}
                onClick={() => void submit()}
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Simpan Keputusan"}
              </Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function EmptyState({
  icon,
  title,
  description,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white px-5 py-8 text-center">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        {icon}
      </span>
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      <p className="max-w-sm text-[11px] leading-relaxed text-slate-500">{description}</p>
    </div>
  );
}

function SuspiciousPanel({
  repeatedPairs,
  ratingJumps,
}: {
  repeatedPairs: SuspiciousPair[];
  ratingJumps: RatingJumpFlag[];
}) {
  if (repeatedPairs.length === 0 && ratingJumps.length === 0) return null;

  return (
    <Card className="border-amber-200 bg-amber-50/60">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base text-amber-900">
          <AlertTriangle className="h-4 w-4" />
          Perlu Perhatian
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-xs text-amber-900">
        {repeatedPairs.length > 0 && (
          <div>
            <p className="font-bold">Pasangan berulang dalam 7 hari</p>
            <ul className="mt-1 space-y-1">
              {repeatedPairs.map((pair) => (
                <li key={pair.key} className="rounded-lg bg-white/70 px-2.5 py-1.5">
                  {pair.names.join(" vs ")} — {pair.count} pertandingan
                </li>
              ))}
            </ul>
          </div>
        )}
        {ratingJumps.length > 0 && (
          <div>
            <p className="font-bold">Lonjakan MPR ≥ 60 poin (30 hari)</p>
            <ul className="mt-1 space-y-1">
              {ratingJumps.map((jump) => (
                <li key={`${jump.matchId}-${jump.userId}`} className="rounded-lg bg-white/70 px-2.5 py-1.5">
                  {jump.name} {jump.delta > 0 ? "+" : ""}
                  {jump.delta} pada &quot;{jump.matchTitle}&quot;
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function AdminReviewClient({ queue }: { queue: AdminReviewQueue }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const runAction = async (match: ReviewMatch, action: AdminAction, draft: ActionDraft) => {
    setBusyId(match.id);
    setError(null);
    setNotice(null);

    const t1 = Number(draft.team1Score);
    const t2 = Number(draft.team2Score);
    const winnerTeam = action === "change_winner" ? (t1 > t2 ? 1 : 2) : undefined;

    try {
      const response = await fetch(`/api/admin/matches/${match.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          winnerTeam,
          team1Score: action === "change_winner" ? t1 : undefined,
          team2Score: action === "change_winner" ? t2 : undefined,
          reason: draft.reason,
        }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || !json.success) {
        setError(json.message ?? "Keputusan admin gagal diproses.");
        return;
      }
      setNotice(json.message ?? "Keputusan admin tersimpan.");
      router.refresh();
    } catch {
      setError("Keputusan admin gagal diproses. Periksa koneksi lalu coba lagi.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      <SuspiciousPanel
        repeatedPairs={queue.repeatedPairs}
        ratingJumps={queue.ratingJumps}
      />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-heading text-lg font-extrabold text-slate-900">
            Antrean Sanggahan
            <Badge variant="destructive" className="ml-2 text-[10px]">
              {queue.disputed.length}
            </Badge>
          </h2>
        </div>
        {queue.disputed.length === 0 ? (
          <EmptyState
            icon={<CheckCircle2 className="h-5 w-5" />}
            title="Tidak ada sanggahan yang menunggu"
            description="Semua hasil yang disanggah sudah diputuskan. Sanggahan baru akan muncul di sini secara otomatis."
          />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
            {queue.disputed.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                busy={busyId === match.id}
                onAction={runAction}
              />
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-heading text-lg font-extrabold text-slate-900">
            Hasil Terkonfirmasi Terbaru
            <Badge variant="secondary" className="ml-2 text-[10px]">
              {queue.confirmed.length}
            </Badge>
          </h2>
          <span className="text-xs font-semibold text-slate-400">
            admin dapat membatalkan atau mengganti pemenang
          </span>
        </div>
        {queue.confirmed.length === 0 ? (
          <EmptyState
            icon={<Trophy className="h-5 w-5" />}
            title="Belum ada hasil terkonfirmasi"
            description="Hasil yang sudah dikonfirmasi akan tampil di sini sehingga admin dapat membatalkan (void) atau mengganti pemenangnya."
          />
        ) : (
          <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
            {queue.confirmed.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                busy={busyId === match.id}
                onAction={runAction}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
