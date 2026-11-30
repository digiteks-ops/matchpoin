"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { SITE_URL } from "@/lib/site-config";
import {
  isReferralCode,
  referralSignupPath,
  referralSignupUrl,
  resolveReferralOrigin,
} from "@/lib/referral/referral-core.mjs";
import { Check, Copy, Download, Link2, MessageCircle } from "lucide-react";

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
  origin: originProp,
  communityName,
}: {
  code: string | null;
  count: number;
  /** Origin dari server (header Host) agar tautan lengkap sejak render pertama. */
  origin?: string;
  /** Nama komunitas/host untuk teks alternatif dan nama file QR. */
  communityName?: string;
}) {
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);
  const [origin, setOrigin] = useState(
    resolveReferralOrigin(SITE_URL, originProp ?? "")
  );
  const validCode = Boolean(code && isReferralCode(code));
  const path = referralSignupPath(code);

  useEffect(() => {
    // Domain dari server lebih dipercaya; browser hanya dipakai bila server
    // tidak mengirim origin.
    if (originProp) return;
    setOrigin(resolveReferralOrigin(SITE_URL, window.location.origin));
  }, [originProp]);

  const fullUrl = validCode
    ? referralSignupUrl(origin, code) || path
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
      const url =
        fullUrl.startsWith("http")
          ? fullUrl
          : referralSignupUrl(window.location.origin, code);
      await navigator.clipboard.writeText(url);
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
    ? `Ayo daftar sekarang gratis, tracking kemampuan tenismu di MatchPoin! Daftar lewat tautan komunitas kami: ${fullUrl}`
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
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <p className="break-all rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-600">
                {fullUrl}
              </p>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={copyLink}
                  className="w-full gap-1.5 text-xs"
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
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
              </div>
            </div>

            {/* QR di bawah tautan pada mobile, di sampingnya pada desktop. */}
            <div className="flex shrink-0 flex-col items-center gap-2 sm:w-40">
              <div className="rounded-lg border border-slate-200 bg-white p-2">
                {qrDataUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={qrDataUrl}
                    alt={`QR code tautan referral ${communityName ?? "host"}`}
                    width={144}
                    height={144}
                    className="h-36 w-36"
                  />
                ) : (
                  <div className="flex h-36 w-36 items-center justify-center rounded-md bg-slate-100 text-center text-[11px] text-slate-500">
                    {qrFailed ? "QR gagal dibuat" : "Membuat QR..."}
                  </div>
                )}
              </div>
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
            Setiap pemain yang mendaftar lewat tautan ini tercatat sebagai
            pendaftar komunitas Anda.
          </p>
        </>
      ) : (
        <p className="mt-2 text-slate-500">
          Tautan referral belum aktif untuk komunitas ini.
        </p>
      )}
    </div>
  );
}