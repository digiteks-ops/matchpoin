"use client";

import React, { useRef, useState } from "react";
import Image from "next/image";
import { assertValidImageFile, compressImage, formatFileSize } from "@/lib/utils/image";
import { Camera, Loader2, X, AlertCircle, CheckCircle2 } from "lucide-react";
import { PHOTO_PROOF_INSTRUCTIONS, PHOTO_PROOF_MAX_BYTES } from "@/lib/matches/photo-proof-core.mjs";

interface PhotoUploadProps {
  matchId: string;
  userId: string;
  /** Daftar object key foto bukti yang sudah diunggah. */
  value: string[];
  onChange: (paths: string[]) => void;
  maxPhotos?: number;
  disabled?: boolean;
  /** Pemain sudah mencentang "Saya konfirmasi foto sesuai ketentuan". */
  confirmed?: boolean;
  onConfirmedChange?: (confirmed: boolean) => void;
}

/**
 * Unggah foto bukti hasil pertandingan.
 *
 * Foto dikompres di browser (sisi panjang ~1280 px) lalu dikirim ke route
 * server. Server memverifikasi isi berkas (magic bytes), menegakkan batas 1 MB,
 * membuang metadata EXIF/GPS, dan menyimpannya di bucket privat. Komponen ini
 * hanya menerima object key, bukan URL publik.
 */
export function PhotoUpload({
  matchId,
  userId,
  value,
  onChange,
  maxPhotos = 1,
  disabled = false,
  confirmed = false,
  onConfirmedChange,
}: PhotoUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Record<string, string>>({});

  const handleFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (disabled) return;

    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;

    setError(null);
    setIsUploading(true);

    try {
      const remaining = maxPhotos - value.length;
      if (remaining <= 0) {
        setError(`Maksimal ${maxPhotos} foto.`);
        return;
      }

      const selected = files.slice(0, remaining);
      const uploaded: string[] = [];
      const newPreviews: Record<string, string> = {};

      for (let i = 0; i < selected.length; i += 1) {
        const file = selected[i];
        assertValidImageFile(file);

        setProgress(`Mengompres foto ${i + 1} dari ${selected.length}...`);
        const compressed = await compressImage(file, {
          maxBytes: PHOTO_PROOF_MAX_BYTES,
          maxDimension: 1280,
          quality: 0.85,
          mimeType: "image/webp",
        });

        setProgress(`Mengunggah foto ${i + 1} dari ${selected.length}...`);
        const formData = new FormData();
        formData.append("file", compressed, compressed.name || `foto-${i + 1}.webp`);

        const response = await fetch(`/api/matches/${matchId}/proof`, {
          method: "POST",
          body: formData,
        });
        const json = (await response.json().catch(() => null)) as
          | { success?: boolean; path?: string; previewUrl?: string; message?: string }
          | null;

        if (!response.ok || !json?.success || !json.path) {
          throw new Error(json?.message || `Gagal mengunggah ${file.name}.`);
        }

        uploaded.push(json.path);
        if (json.previewUrl) newPreviews[json.path] = json.previewUrl;
      }

      setPreviews((current) => ({ ...current, ...newPreviews }));
      onChange([...value, ...uploaded]);
      if (onConfirmedChange && uploaded.length > 0) onConfirmedChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengunggah foto.");
    } finally {
      setIsUploading(false);
      setProgress(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const removePhoto = async (path: string) => {
    onChange(value.filter((entry) => entry !== path));
    if (onConfirmedChange) onConfirmedChange(false);
    setPreviews((current) => {
      const next = { ...current };
      delete next[path];
      return next;
    });

    try {
      await fetch(`/api/matches/${matchId}/proof`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
    } catch (err) {
      console.warn("Gagal menghapus foto bukti:", err);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-slate-700">Foto Bukti Hasil (wajib, 1 foto)</span>
        <span className="text-[10px] text-slate-400">Dikompres otomatis ≤ 1 MB</span>
      </div>

      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-900">
        <p className="font-bold">Ketentuan foto bukti</p>
        <p>{PHOTO_PROOF_INSTRUCTIONS}</p>
      </div>

      {value.length === 0 && !isUploading && (
        <p className="flex items-center gap-1.5 text-[11px] text-red-600">
          <AlertCircle className="h-3.5 w-3.5" />
          Foto bukti hasil pertandingan wajib diunggah sebelum mengirim hasil.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {value.map((path) => (
          <div
            key={path}
            className="relative h-24 w-24 overflow-hidden rounded-lg border border-slate-200 bg-slate-100"
          >
            {previews[path] ? (
              <Image
                src={previews[path]}
                alt="Foto bukti pertandingan"
                fill
                className="object-cover"
                sizes="96px"
                unoptimized
              />
            ) : (
              <span className="flex h-full items-center justify-center text-[10px] text-slate-400">
                Foto tersimpan
              </span>
            )}
            <button
              type="button"
              onClick={() => removePhoto(path)}
              disabled={disabled}
              className="absolute right-1 top-1 rounded-full bg-slate-900/70 p-0.5 text-white disabled:opacity-50"
              aria-label="Hapus foto"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        ))}

        {value.length < maxPhotos && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={isUploading || disabled}
            className="flex h-24 w-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 text-slate-400 hover:bg-slate-100 disabled:opacity-50"
          >
            {isUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
            <span className="text-[9px] font-semibold">{isUploading ? "Mengunggah" : "Ambil / Pilih"}</span>
          </button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={handleFiles}
        className="hidden"
      />

      {error && (
        <p className="flex items-center gap-1.5 text-[11px] text-red-600">
          <AlertCircle className="h-3.5 w-3.5" />
          {error}
        </p>
      )}

      {isUploading && (
        <p className="text-[10px] text-slate-400">
          {progress ?? "Mengompres dan mengunggah foto..."} Maks {formatFileSize(PHOTO_PROOF_MAX_BYTES)}.
        </p>
      )}

      {onConfirmedChange && (
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-700">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(event) => onConfirmedChange(event.target.checked)}
            disabled={disabled || value.length === 0}
            className="mt-0.5 h-4 w-4 shrink-0 accent-matchpoin-navy"
          />
          <span className="flex items-start gap-1.5">
            {confirmed && <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />}
            Saya konfirmasi foto sesuai ketentuan
          </span>
        </label>
      )}
    </div>
  );
}
