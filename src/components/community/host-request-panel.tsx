"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatIndonesianDate } from "@/lib/utils";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import type {
  HostableCommunity,
  MyHostRequest,
} from "@/lib/supabase/community-host-service";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Loader2,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";

interface HostRequestPanelProps {
  request: MyHostRequest | null;
  communities: HostableCommunity[];
  /** Tab yang langsung terbuka; host yang sudah aktif biasanya ingin mendaftarkan komunitas baru. */
  initialTab?: "join" | "new";
}

const STATUS_LABEL: Record<MyHostRequest["status"], string> = {
  pending: "Menunggu Keputusan",
  approved: "Disetujui",
  rejected: "Ditolak",
};

/**
 * Panel "Jadi Host" untuk pemain. Menampilkan status pengajuan yang sedang
 * berjalan, dan formulir dua jalur: bergabung sebagai host ke komunitas yang
 * sudah ada, atau mendaftarkan komunitas baru.
 */
export function HostRequestPanel({ request, communities, initialTab = "join" }: HostRequestPanelProps) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [communityId, setCommunityId] = useState(communities[0]?.id ?? "");
  const [joinMessage, setJoinMessage] = useState("");

  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [description, setDescription] = useState("");
  const [adminPhone, setAdminPhone] = useState("");

  async function submit(body: Record<string, unknown>, key: string, success: string) {
    setBusy(key);
    setError(null);
    setNotice(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      setBusy(null);
      return;
    }
    try {
      const response = await fetch("/api/host-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice(success);
      setJoinMessage("");
      setName("");
      setCity("");
      setDescription("");
      setAdminPhone("");
      router.refresh();
    } catch (err) {
      logError("host-request.ui", err);
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setBusy(null);
    }
  }

  function handleJoin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!communityId) {
      setError("Pilih komunitas terlebih dahulu.");
      return;
    }
    void submit(
      { action: "join", communityId, message: joinMessage },
      "join",
      "Pengajuan host terkirim. Host utama komunitas akan meninjaunya."
    );
  }

  function handleNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submit(
      {
        action: "new",
        communityName: name,
        city,
        description,
        adminPhone,
      },
      "new",
      "Pendaftaran komunitas terkirim. Super Admin akan meninjaunya."
    );
  }

  async function cancelRequest() {
    if (!request) return;
    setBusy("cancel");
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/host-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancel", requestId: request.id }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };
      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setNotice("Pengajuan dibatalkan.");
      router.refresh();
    } catch (err) {
      logError("host-request.cancel", err);
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setBusy(null);
    }
  }

  const pending = request?.status === "pending";

  return (
    <Card className="border-slate-200">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4 text-matchpoin-tennis" />
          Jadi Host
        </CardTitle>
        <CardDescription className="text-xs">
          Host dapat mengelola komunitas dan menyelenggarakan pertandingan. Pilih salah satu
          jalur di bawah.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {request && (
          <div
            className={`rounded-xl border p-3 text-xs ${
              request.status === "pending"
                ? "border-amber-200 bg-amber-50 text-amber-800"
                : request.status === "approved"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-rose-200 bg-rose-50 text-rose-700"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-bold">
                {request.status === "pending" ? (
                  <Clock className="h-3.5 w-3.5" />
                ) : request.status === "approved" ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <XCircle className="h-3.5 w-3.5" />
                )}
                {STATUS_LABEL[request.status]}
              </span>
              <Badge variant="outline" className="text-[10px]">
                {request.kind === "new" ? "Komunitas baru" : "Host tambahan"}
              </Badge>
            </div>
            <p className="mt-1.5">
              {request.communityName} · dikirim{" "}
              {formatIndonesianDate(request.createdAt, {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </p>
            {request.note && (
              <p className="mt-1.5 rounded-lg bg-white/70 p-2 text-[11px] leading-relaxed">
                Catatan: {request.note}
              </p>
            )}
            {pending && (
              <div className="mt-2 flex justify-end">
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7 text-[11px] text-rose-600 hover:bg-rose-100"
                  disabled={busy === "cancel"}
                  onClick={() => void cancelRequest()}
                >
                  {busy === "cancel" && <Loader2 className="mr-1 h-3 w-3 animate-spin" />}
                  Batalkan pengajuan
                </Button>
              </div>
            )}
          </div>
        )}

        {error && (
          <p className="flex items-start gap-1.5 text-xs text-rose-600">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {error}
          </p>
        )}
        {notice && (
          <p className="flex items-start gap-1.5 text-xs text-emerald-600">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {notice}
          </p>
        )}

        {!pending && (
          <Tabs defaultValue={initialTab}>
            <TabsList className="w-full">
              <TabsTrigger value="join" className="flex-1 text-xs">
                Komunitas yang ada
              </TabsTrigger>
              <TabsTrigger value="new" className="flex-1 text-xs">
                Komunitas baru
              </TabsTrigger>
            </TabsList>

            <TabsContent value="join" className="pt-3">
              {communities.length === 0 ? (
                <p className="text-xs text-slate-500">
                  Anda sudah menjadi host di semua komunitas, atau belum ada komunitas lain
                  yang dapat diikuti. Daftarkan komunitas baru pada tab di samping.
                </p>
              ) : (
                <form className="space-y-3" onSubmit={handleJoin}>
                  <div className="space-y-1.5">
                    <Label htmlFor="host-community">Pilih Komunitas</Label>
                    <select
                      id="host-community"
                      value={communityId}
                      onChange={(event) => setCommunityId(event.target.value)}
                      className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-matchpoin-navy/30"
                    >
                      {communities.map((community) => (
                        <option key={community.id} value={community.id}>
                          {community.name}
                          {community.city ? ` — ${community.city}` : ""}
                        </option>
                      ))}
                    </select>
                    <p className="text-[11px] text-slate-500">
                      Pengajuan diputuskan oleh host utama komunitas yang dipilih.
                    </p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="host-message">Alasan (opsional)</Label>
                    <textarea
                      id="host-message"
                      value={joinMessage}
                      onChange={(event) => setJoinMessage(event.target.value)}
                      rows={2}
                      maxLength={500}
                      placeholder="Contoh: saya rutin mengadakan latihan di komunitas ini."
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-matchpoin-navy/30"
                    />
                  </div>
                  <Button
                    type="submit"
                    variant="tennis"
                    disabled={busy === "join"}
                    className="gap-1.5 text-xs font-bold text-matchpoin-navy"
                  >
                    {busy === "join" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Ajukan Jadi Host
                  </Button>
                </form>
              )}
            </TabsContent>

            <TabsContent value="new" className="pt-3">
              <form className="space-y-3" onSubmit={handleNew}>
                <div className="space-y-1.5">
                  <Label htmlFor="new-community-name">Nama Komunitas / Klub</Label>
                  <Input
                    id="new-community-name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Contoh: Komunitas Tenis Makassar"
                    maxLength={80}
                    required
                  />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-community-city">Kota</Label>
                    <Input
                      id="new-community-city"
                      value={city}
                      onChange={(event) => setCity(event.target.value)}
                      placeholder="Makassar"
                      maxLength={80}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="new-community-phone">WhatsApp Admin</Label>
                    <Input
                      id="new-community-phone"
                      type="tel"
                      value={adminPhone}
                      onChange={(event) => setAdminPhone(event.target.value)}
                      placeholder="08xxxxxxxxxx"
                      maxLength={32}
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-community-description">Deskripsi (opsional)</Label>
                  <textarea
                    id="new-community-description"
                    value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    rows={2}
                    maxLength={1000}
                    placeholder="Lokasi lapangan, jadwal main, atau info lain."
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-matchpoin-navy/30"
                  />
                </div>
                <p className="flex items-start gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-relaxed text-slate-600">
                  <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-matchpoin-navy" />
                  Komunitas baru dibuat setelah disetujui Super Admin. Anda otomatis menjadi
                  host utamanya.
                </p>
                <Button
                  type="submit"
                  variant="tennis"
                  disabled={busy === "new" || name.trim().length < 2}
                  className="gap-1.5 text-xs font-bold text-matchpoin-navy"
                >
                  {busy === "new" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  Daftarkan Komunitas
                </Button>
              </form>
            </TabsContent>
          </Tabs>
        )}

        <p className="border-t border-slate-100 pt-3 text-[11px] leading-relaxed text-slate-500">
          Ingin sekadar bermain?{" "}
          <Link href="/communities" className="font-semibold text-matchpoin-navy hover:underline">
            Gabung sebagai anggota komunitas
          </Link>
          .
        </p>
      </CardContent>
    </Card>
  );
}
