"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { CommunityLogo } from "@/components/community/community-logo";
import { createClient } from "@/lib/supabase/client";
import {
  COMMUNITY_LOGO_BUCKET,
  COMMUNITY_LOGO_MAX_BYTES,
  communityLogoStoragePath,
} from "@/lib/community/logo";
import { assertValidImageFile, compressImage } from "@/lib/utils/image";
import {
  ERROR_GENERIC,
  ERROR_NETWORK,
  isOffline,
  logError,
} from "@/lib/errors";
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Save,
  Trash2,
} from "lucide-react";

interface CommunityLogoUploaderProps {
  communityId: string;
  communityName: string;
  logoUrl: string | null;
}

export function CommunityLogoUploader({
  communityId,
  communityName,
  logoUrl,
}: CommunityLogoUploaderProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const objectUrlRef = useRef<string | null>(null);

  const [currentLogoUrl, setCurrentLogoUrl] = useState(logoUrl);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, []);

  const clearPreview = () => {
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    setPreviewUrl(null);
    setSelectedFile(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setError(null);
    setSuccess(null);

    if (file.size > COMMUNITY_LOGO_MAX_BYTES) {
      setError("Ukuran logo maksimal 2 MB.");
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    try {
      assertValidImageFile(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : ERROR_GENERIC);
      if (inputRef.current) inputRef.current.value = "";
      return;
    }

    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    const objectUrl = URL.createObjectURL(file);
    objectUrlRef.current = objectUrl;

    setPreviewUrl(objectUrl);
    setSelectedFile(file);
  };

  const handleSave = async () => {
    if (!selectedFile) return;

    setError(null);
    setSuccess(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setIsSaving(true);
    let uploadedPath: string | null = null;
    try {
      const compressed = await compressImage(selectedFile, {
        maxBytes: 300 * 1024,
        maxDimension: 512,
        quality: 0.8,
        mimeType: "image/webp",
      });

      const extension = compressed.type === "image/webp" ? "webp" : "jpg";
      uploadedPath = communityLogoStoragePath(
        communityId,
        extension,
        crypto.randomUUID()
      );

      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(COMMUNITY_LOGO_BUCKET)
        .upload(uploadedPath, compressed, {
          upsert: false,
          cacheControl: "3600",
          contentType: compressed.type,
        });

      if (uploadError) {
        logError("community.logo.upload", uploadError, { communityId });
        throw new Error("Gagal mengunggah logo. Coba lagi.");
      }

      const response = await fetch(`/api/communities/${communityId}/logo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ objectKey: uploadedPath }),
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        logoUrl?: string | null;
        message?: string;
      };

      if (!response.ok || json.success === false) {
        await supabase.storage.from(COMMUNITY_LOGO_BUCKET).remove([uploadedPath]);
        setError(json.message || ERROR_GENERIC);
        return;
      }

      setCurrentLogoUrl(json.logoUrl ?? null);
      clearPreview();
      setSuccess("Logo komunitas disimpan.");
      router.refresh();
    } catch (err) {
      logError("community.logo.save.ui", err, { communityId });
      if (uploadedPath) {
        const supabase = createClient();
        await supabase.storage.from(COMMUNITY_LOGO_BUCKET).remove([uploadedPath]);
      }
      setError(err instanceof Error ? err.message : isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setIsSaving(false);
    }
  };

  const handleRemove = async () => {
    if (!window.confirm("Hapus logo komunitas? Logo default akan ditampilkan.")) return;

    setError(null);
    setSuccess(null);
    if (isOffline()) {
      setError(ERROR_NETWORK);
      return;
    }

    setIsRemoving(true);
    try {
      const response = await fetch(`/api/communities/${communityId}/logo`, {
        method: "DELETE",
      });
      const json = (await response.json().catch(() => ({}))) as {
        success?: boolean;
        message?: string;
      };

      if (!response.ok || json.success === false) {
        setError(json.message || ERROR_GENERIC);
        return;
      }

      setCurrentLogoUrl(null);
      clearPreview();
      setSuccess("Logo komunitas dihapus.");
      router.refresh();
    } catch (err) {
      logError("community.logo.remove.ui", err, { communityId });
      setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
    } finally {
      setIsRemoving(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <CommunityLogo
          src={previewUrl ?? currentLogoUrl}
          name={communityName}
          size="xl"
        />
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSaving || isRemoving}
              onClick={() => inputRef.current?.click()}
              className="gap-1.5 text-xs"
            >
              <ImagePlus className="h-3.5 w-3.5" />
              {currentLogoUrl ? "Ganti Logo" : "Pilih Logo"}
            </Button>
            {selectedFile && (
              <Button
                type="button"
                variant="tennis"
                size="sm"
                disabled={isSaving || isRemoving}
                onClick={() => void handleSave()}
                className="gap-1.5 text-xs font-bold text-matchpoin-navy"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Simpan Logo
              </Button>
            )}
            {currentLogoUrl && !selectedFile && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isSaving || isRemoving}
                onClick={() => void handleRemove()}
                className="gap-1.5 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              >
                {isRemoving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                Hapus Logo
              </Button>
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500">
            JPG, PNG, atau WEBP. Maksimal 2 MB dan otomatis diperkecil ke 512 x
            512 piksel.
          </p>
        </div>
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleFileChange}
      />

      {error && (
        <p className="flex items-start gap-1.5 text-xs text-rose-600">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
      {success && (
        <p className="flex items-start gap-1.5 text-xs text-emerald-600">
          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {success}
        </p>
      )}
    </div>
  );
}