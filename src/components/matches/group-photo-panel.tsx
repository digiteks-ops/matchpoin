"use client";

import React, { useRef, useState } from "react";
import { Camera, Loader2, Trash2, AlertCircle, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { assertValidImageFile, compressImage, formatFileSize } from "@/lib/utils/image";
import {
  GROUP_PHOTO_HELP,
  GROUP_PHOTO_LABEL,
  GROUP_PHOTO_MAX_BYTES,
} from "@/lib/matches/group-photo-core.mjs";

interface GroupPhotoPanelProps {
  matchId: string;
  /** URL publik foto bersama, null bila belum ada. */
  photoUrl: string | null;
  /** Penyelenggara atau peserta pertandingan. */
  canManage: boolean;
}

/**
 * Foto bersama pertandingan — OPSIONAL, satu foto per pertandingan.
 *
 * Foto dikompres di browser lalu dikirim ke route server yang memverifikasi isi
 * berkas dan menyimpannya di bucket publik. Mengunggah foto baru menggantikan
 * foto lama, jadi selalu paling banyak satu foto per pertandingan.
 */
export function GroupPhotoPanel({ matchId, photoUrl, canManage }: GroupPhotoPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [currentUrl, setCurrentUrl] = useState<string | null>(photoUrl);
  const [isUploading, setIsUploading] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file || !canManage) return;

    setError(null);
    setIsUploading(true);
    try {
      assertValidImageFile(file);
      const compressed = await compressImage(file, {
        maxBytes: GROUP_PHOTO_MAX_BYTES,
        maxDimension: 1600,
        quality: 0.85,
        mimeType: "image/webp",
      });

      const form = new FormData();
      form.append("file", compressed, compressed.name || "foto-bersama.webp");

      const response = await fetch(`/api/matches/${matchId}/group-photo`, {
        method: "POST",
        body: form,
      });
      const json = (await response.json().catch(() => null)) as
        | { success?: boolean; url?: string; message?: string }
        | null;

      if (!response.ok || !json?.success || !json.url) {
        throw new Error(json?.message || "Foto bersama gagal diunggah.");
      }
      setCurrentUrl(json.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto bersama gagal diunggah.");
    } finally {
      setIsUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = async () => {
    if (!canManage) return;
    setError(null);
    setIsRemoving(true);
    try {
      const response = await fetch(`/api/matches/${matchId}/group-photo`, { method: "DELETE" });
      const json = (await response.json().catch(() => null)) as
        | { success?: boolean; message?: string }
        | null;
      if (!response.ok || !json?.success) {
        throw new Error(json?.message || "Foto bersama gagal dihapus.");
      }
      setCurrentUrl(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Foto bersama gagal dihapus.");
    } finally {
      setIsRemoving(false);
    }
  };

  // Pengunjung tanpa foto tidak perlu melihat apa pun.
  if (!currentUrl && !canManage) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-bold text-slate-800">
          <Users className="h-4 w-4 text-matchpoin-tennis" />
          {GROUP_PHOTO_LABEL}
        </p>
        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
          Opsional · 1 foto
        </span>
      </div>

      {currentUrl ? (
        <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={currentUrl}
            alt={`Foto bersama pertandingan`}
            className="h-auto w-full object-cover"
            loading="lazy"
          />
          {canManage && (
            <div className="absolute right-2 top-2 flex gap-1.5">
              <button
                type="button"
                onClick={() => inputRef.current?.click()}
                disabled={isUploading || isRemoving}
                className="rounded-full bg-slate-900/70 p-1.5 text-white disabled:opacity-50"
                aria-label="Ganti foto bersama"
              >
                {isUploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Camera className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={remove}
                disabled={isUploading || isRemoving}
                className="rounded-full bg-slate-900/70 p-1.5 text-white disabled:opacity-50"
                aria-label="Hapus foto bersama"
              >
                {isRemoving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-[11px] leading-relaxed text-slate-500">{GROUP_PHOTO_HELP}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full gap-2 text-[11px]"
            disabled={isUploading}
            onClick={() => inputRef.current?.click()}
          >
            {isUploading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Camera className="h-3.5 w-3.5" />
            )}
            {isUploading ? "Mengunggah..." : "Tambah Foto Bersama"}
          </Button>
          <p className="text-center text-[10px] text-slate-400">
            JPG, PNG, atau WEBP · dikompres otomatis ≤ {formatFileSize(GROUP_PHOTO_MAX_BYTES)}
          </p>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={upload}
        className="hidden"
      />

      {error && (
        <p className="mt-2 flex items-start gap-1.5 text-[11px] text-red-600">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}