"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SITE_URL } from "@/lib/site-config";
import {
  isReferralCode,
  referralJoinPath,
  referralJoinUrl,
  resolveReferralOrigin,
} from "@/lib/referral/referral-core.mjs";
import { Check, Copy, Download, Link2, MessageCircle, Users } from "lucide-react";
import { PlayerName } from "@/components/players/player-name";
import { formatIndonesianDate } from "@/lib/utils";

export interface ReferralRegistrant {
  id: string;
  playerId: string;
  playerName: string | null;
  playerRating: number | null;
  playerEmail: string;
  playerWhatsapp: string | null;
  createdAt: string;
}

function filenameSlug(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "host"
  );
}

export function ReferralLinkCard({
  code,
  count,
  communityName,
  registrations = [],
}: {
  code: string | null;
  count: number;
  /** Nama komunitas/host untuk teks alternatif dan nama file QR. */
  communityName?: string;
  registrations?: ReferralRegistrant[];
}) {
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  // Tautan dan QR selalu memakai domain publik dari SITE_URL, bukan
  // localhost atau domain preview deployment.
  const origin = resolveReferralOrigin(SITE_URL, "");
  const validCode = Boolean(code && isReferralCode(code));
  const path = referralJoinPath(code, { autoJoin: true });

  const fullUrl = validCode
    ? referralJoinUrl(origin, code, { autoJoin: true }) || path
    : path;

  // QR memakai string yang sama persis dengan tautan di atas (tanpa parameter
  // tambahan). Digambar di browser supaya tidak ada berkas yang disimpan.
  useEffect(() => {
    if (!validCode) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    setQrFailed(false);
    (async () => {
      try {
        const QRCode = (await import("qrcode")).default;
        const dataUrl = await QRCode.toDataURL(fullUrl, {
          // Level H menyisakan ruang koreksi cukup bila nanti logo komunitas
          // ditempatkan di tengah QR.
          errorCorrectionLevel: "H",
          margin: 4,
          width: 1024,
          color: { dark: "#0f172a", light: "#ffffff" },
        });
        if (!cancelled) setQrDataUrl(dataUrl);
      } catch {
        if (!cancelled) setQrFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fullUrl, validCode]);

  const copyLink = async () => {
    if (!validCode) return;
    try {
      // Salin URL yang sama persis dengan yang tampil dan yang di-encode di QR.
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const downloadQr = () => {
    if (!qrDataUrl) return;
    const filename = `matchpoin-referral-${filenameSlug(
      communityName ?? code ?? "host"
    )}.png`;
    const link = document.createElement("a");
    link.href = qrDataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const shareMessage = validCode
    ? `Ayo daftar sekarang gratis, tracking kemampuan tenismu di MatchPoin! Buka tautan komunitas kami untuk langsung bergabung${fullUrl ? `: ${fullUrl}` : "."}`
    : "";

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-1.5 font-semibold text-slate-700">
          <Link2 className="h-3.5 w-3.5 text-matchpoin-tennis" />
          Tautan Referral
        </span>
        <span className="text-slate-500">{count} pendaftar</span>
      </div>
      {validCode ? (
        <>
          <p className="mt-2 text-[11px] font-medium leading-snug text-slate-600">
            Ayo daftar sekarang gratis, tracking kemampuan tenismu di MatchPoin!
          </p>
          <div className="mt-2 space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="min-w-0 flex-1 space-y-2">
                <p className="select-all break-all rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-600">
                  {fullUrl}
                </p>
                <p className="text-[11px] leading-snug text-slate-500">
                  Salin tautan ini atau minta pemain memindai QR di sampingnya.
                </p>
              </div>
              <div className="flex shrink-0 justify-center rounded-lg border border-slate-200 bg-white p-2">
                {qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt={`QR code tautan referral ${communityName ?? "host"}`}
                    width={128}
                    height={128}
                    className="h-32 w-32"
                  />
                ) : (
                  <div className="flex h-32 w-32 items-center justify-center rounded-md bg-slate-100 px-2 text-center text-[11px] text-slate-500">
                    {qrFailed ? "QR gagal dibuat" : "Membuat QR..."}
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={copyLink}
                className="w-full gap-1.5 text-xs"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Tersalin" : "Salin Link"}
              </Button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(shareMessage)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                Bagikan
              </a>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={downloadQr}
                disabled={!qrDataUrl}
                className="w-full gap-1.5 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                Download QR
              </Button>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-snug text-slate-500">
            Tautan ini dibuat dari dasbor host, jadi pemain yang membukanya
            langsung bergabung ke komunitas Anda. Pemain baru mendaftar lebih
            dulu, lalu otomatis menjadi anggota komunitas.
          </p>
          <div className="mt-3 border-t border-slate-200/80 pt-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                <Users className="h-3.5 w-3.5 text-slate-500" />
                Pendaftar melalui Tautan Ini
              </span>
              <span className="text-[11px] text-slate-500">{count}</span>
            </div>
            {registrations.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 bg-white px-3 py-2.5 text-[11px] text-slate-500">
                Belum ada pemain yang mendaftar melalui tautan referral ini.
              </p>
            ) : (
              <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                {registrations.map((reg) => (
                  <li
                    key={reg.id}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 truncate text-xs font-semibold text-slate-800">
                        <PlayerName
                          name={reg.playerName || "Pemain"}
                          rating={reg.playerRating}
                        />
                      </p>
                      <span className="shrink-0 text-[10px] text-slate-400">
                        {formatIndonesianDate(reg.createdAt)}
                      </span>
                    </div>
                    {(reg.playerEmail || reg.playerWhatsapp) && (
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {[reg.playerEmail, reg.playerWhatsapp]
                          .filter(Boolean)
                          .join(" • ")}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : (
        <p className="mt-2 text-slate-500">
          Tautan referral belum aktif untuk komunitas ini.
        </p>
      )}
    </div>
  );
}