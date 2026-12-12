"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ERROR_GENERIC, logError } from "@/lib/errors";
import { WhatsappBroadcast } from "@/components/admin/whatsapp-broadcast";
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Send,
  Wifi,
  WifiOff,
} from "lucide-react";

interface StatusResponse {
  success?: boolean;
  provider?: "gowa" | "legacy" | "wame";
  gowa?: {
    enabled: boolean;
    reachable: boolean;
    connected: boolean;
    loggedIn: boolean;
    error?: string;
  };
  outbox?: {
    queued: number;
    sending: number;
    sent: number;
    failed: number;
    lastErrors: Array<{ id: string; type: string; error: string | null; createdAt: string }>;
  };
  message?: string;
}

const PROVIDER_LABEL: Record<string, string> = {
  gowa: "GOWA (satu klik)",
  legacy: "Gateway lama (Fonnte/Wablas)",
  wame: "Belum aktif (fallback wa.me)",
};

const GOWA_ERROR_LABEL: Record<string, string> = {
  "kredensial-belum-lengkap":
    "Gateway diminta aktif, tetapi alamat atau kredensial GOWA belum diisi di server.",
  "tidak-terjangkau":
    "Instance GOWA tidak dapat dihubungi. Periksa alamat instance dan koneksinya.",
  "http-401": "Kredensial gateway ditolak (401). Periksa kredensial GOWA di server.",
  "http-403": "Akses gateway ditolak (403). Periksa izin instance GOWA.",
};

export function WhatsappStatusClient({ canBroadcast = false }: { canBroadcast?: boolean }) {
  const [data, setData] = useState<StatusResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [message, setMessage] = useState("");
  const [isTesting, setIsTesting] = useState(false);
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch("/api/admin/whatsapp/status", { cache: "no-store" });
      const json = (await response.json().catch(() => ({}))) as StatusResponse;
      if (!response.ok || !json.success) throw new Error(json.message || ERROR_GENERIC);
      setData(json);
    } catch (err) {
      logError("admin.whatsapp.ui.load", err);
      setError(err instanceof Error ? err.message : ERROR_GENERIC);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const sendTest = async () => {
    setTestNotice(null);
    setIsTesting(true);
    try {
      const response = await fetch("/api/admin/whatsapp/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, message }),
      });
      const json = (await response.json().catch(() => ({}))) as { message?: string };
      setTestNotice(json.message ?? (response.ok ? "Pesan tes terkirim." : ERROR_GENERIC));
      if (response.ok) setMessage("");
      await load();
    } catch (err) {
      logError("admin.whatsapp.ui.test", err);
      setTestNotice(ERROR_GENERIC);
    } finally {
      setIsTesting(false);
    }
  };

  const processQueue = async () => {
    setIsProcessing(true);
    try {
      await fetch("/api/whatsapp/process", { method: "POST" });
      await load();
    } catch (err) {
      logError("admin.whatsapp.ui.process", err);
    } finally {
      setIsProcessing(false);
    }
  };

  const retry = async (id: string) => {
    await fetch("/api/admin/whatsapp/retry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await load();
  };

  const gowa = data?.gowa;
  const outbox = data?.outbox;
  const connected = Boolean(gowa?.enabled && gowa?.reachable && gowa?.connected && gowa?.loggedIn);

  return (
    <div className="space-y-5">
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              {connected ? (
                <Wifi className="h-4 w-4 text-emerald-600" />
              ) : (
                <WifiOff className="h-4 w-4 text-amber-600" />
              )}
              Gateway
            </CardTitle>
            <CardDescription className="text-xs">
              Penyedia aktif: {PROVIDER_LABEL[data?.provider ?? "wame"]}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {isLoading ? (
              <p className="flex items-center gap-2 text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> Memeriksa gateway...
              </p>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">GOWA aktif</span>
                  <Badge variant={gowa?.enabled ? "tennis" : "secondary"}>
                    {gowa?.enabled ? "Ya" : "Tidak"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">Terjangkau</span>
                  <Badge variant={gowa?.reachable ? "tennis" : "secondary"}>
                    {gowa?.reachable ? "Ya" : "Tidak"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">WhatsApp tertaut</span>
                  <Badge variant={connected ? "tennis" : "destructive"}>
                    {connected ? "Terhubung" : "Belum"}
                  </Badge>
                </div>
                {gowa?.error && (
                  <p className="flex items-start gap-1.5 text-xs text-amber-700">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />{" "}
                    {GOWA_ERROR_LABEL[gowa.error] ?? gowa.error}
                  </p>
                )}
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-1 gap-1.5 text-xs"
                  onClick={load}
                  disabled={isLoading}
                >
                  <RefreshCw className="h-3.5 w-3.5" /> Muat ulang status
                </Button>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Antrean pesan</CardTitle>
            <CardDescription className="text-xs">
              Pesan diproses bertahap dengan jeda 3–8 detik.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="grid grid-cols-2 gap-2">
              {[
                ["Menunggu", outbox?.queued ?? 0],
                ["Diproses", outbox?.sending ?? 0],
                ["Terkirim", outbox?.sent ?? 0],
                ["Gagal", outbox?.failed ?? 0],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-lg bg-slate-50 p-2 text-center">
                  <p className="text-lg font-bold text-slate-900">{value}</p>
                  <p className="text-[10px] uppercase tracking-wide text-slate-500">{label}</p>
                </div>
              ))}
            </div>
            {data?.provider === "wame" && (outbox?.queued ?? 0) > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-800">
                Gateway nonaktif. Pesan baru tidak masuk antrean; sisa antrean lama
                akan diproses setelah gateway diaktifkan kembali.
              </p>
            )}
            <Button
              size="sm"
              className="w-full gap-1.5 text-xs"
              onClick={processQueue}
              disabled={isProcessing}
            >
              {isProcessing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Proses antrean sekarang
            </Button>
          </CardContent>
        </Card>
      </div>

      <WhatsappBroadcast canBroadcast={canBroadcast} />

      <Card className="border-slate-200">
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Kirim pesan tes</CardTitle>
          <CardDescription className="text-xs">
            Hanya ke nomor yang Anda kenal. Nomor tidak disimpan di log.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="wa-test-phone" className="text-xs">
                Nomor WhatsApp
              </Label>
              <Input
                id="wa-test-phone"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                placeholder="0812xxxxxxx"
                inputMode="tel"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="wa-test-message" className="text-xs">
                Pesan (opsional)
              </Label>
              <Input
                id="wa-test-message"
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Pesan tes dari MATCHPOIN"
              />
            </div>
            <Button
              onClick={sendTest}
              disabled={isTesting || !phone.trim()}
              className="gap-1.5 text-xs"
            >
              {isTesting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              Kirim
            </Button>
          </div>
          {testNotice && (
            <p className="flex items-center gap-1.5 text-xs text-slate-600">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> {testNotice}
            </p>
          )}
        </CardContent>
      </Card>

      {outbox && outbox.lastErrors.length > 0 && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Pesan gagal terakhir</CardTitle>
            <CardDescription className="text-xs">
              Periksa gateway, lalu coba lagi.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {outbox.lastErrors.map((row) => (
              <div
                key={row.id}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 p-2 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-semibold text-slate-800">{row.type}</p>
                  <p className="truncate text-slate-500">{row.error || "tanpa detail"}</p>
                </div>
                <Button size="sm" variant="outline" className="text-[11px]" onClick={() => retry(row.id)}>
                  Coba lagi
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
        <p className="flex items-start gap-1.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>
            Pengiriman massal ke orang yang tidak mengenal pengirim dapat membuat
            nomor WhatsApp diblokir. Undangan hanya dikirim ke pemain MATCHPOIN
            terdaftar, dengan batas 30 pesan/pembuat/hari dan 60 pesan/jam, serta
            menghormati preferensi berhenti (opt-out).
          </span>
        </p>
      </div>
    </div>
  );
}
