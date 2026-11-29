"use client";

import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { ERROR_GENERIC, logError } from "@/lib/errors";

/**
 * Preferensi WhatsApp: bila dimatikan (opt-out), undangan dan notifikasi
 * otomatis tidak dikirim ke nomor ini. Pengaturan disimpan di server.
 */
export function WhatsappOptOutToggle() {
  const [optOut, setOptOut] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/profile/whatsapp-opt-out", { cache: "no-store" });
        const json = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          optOut?: boolean;
        };
        if (!cancelled && response.ok && json.success) setOptOut(Boolean(json.optOut));
      } catch (err) {
        logError("profile.whatsapp_opt_out.load", err);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async () => {
    const next = !optOut;
    setIsSaving(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch("/api/profile/whatsapp-opt-out", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optOut: next }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        optOut?: boolean;
        message?: string;
      };
      if (!response.ok || !json.success) {
        setError(json.message || ERROR_GENERIC);
        return;
      }
      setOptOut(Boolean(json.optOut));
      setMessage(json.message ?? "Preferensi disimpan.");
    } catch (err) {
      logError("profile.whatsapp_opt_out.save", err);
      setError(ERROR_GENERIC);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 p-2.5">
      <label className="flex cursor-pointer items-start gap-2">
        <input
          type="checkbox"
          checked={!optOut}
          onChange={toggle}
          disabled={isLoading || isSaving}
          className="mt-0.5 h-4 w-4 rounded border-slate-300"
        />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5 font-semibold text-slate-800">
            Terima undangan &amp; notifikasi WhatsApp
            {(isLoading || isSaving) && <Loader2 className="h-3 w-3 animate-spin" />}
          </span>
          <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
            Matikan untuk berhenti menerima undangan dan notifikasi otomatis lewat
            WhatsApp. Notifikasi di dalam aplikasi tetap tersedia.
          </span>
        </span>
      </label>
      {message && <p className="mt-1.5 text-[11px] text-emerald-700">{message}</p>}
      {error && <p className="mt-1.5 text-[11px] text-rose-600">{error}</p>}
    </div>
  );
}
