"use client";

import { useState } from "react";
import Image from "next/image";
import { Users } from "lucide-react";
import { cn } from "@/lib/utils";

export type CommunityLogoSize = "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_CLASSES: Record<CommunityLogoSize, string> = {
  xs: "h-6 w-6",
  sm: "h-8 w-8",
  md: "h-12 w-12",
  lg: "h-16 w-16",
  xl: "h-20 w-20",
};

const SIZE_PIXELS: Record<CommunityLogoSize, number> = {
  xs: 24,
  sm: 32,
  md: 48,
  lg: 64,
  xl: 80,
};

const ICON_CLASSES: Record<CommunityLogoSize, string> = {
  xs: "h-3.5 w-3.5",
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-7 w-7",
  xl: "h-9 w-9",
};

interface CommunityLogoProps {
  src?: string | null;
  name?: string | null;
  size?: CommunityLogoSize;
  className?: string;
  priority?: boolean;
}

/**
 * One reusable community logo with size variants and a default fallback.
 * When `src` is empty — or the stored file cannot be loaded — it renders the
 * MATCHPOIN community emblem instead of a broken image.
 */
export function CommunityLogo({
  src,
  name,
  size = "md",
  className,
  priority = false,
}: CommunityLogoProps) {
  const label = name?.trim() || "Komunitas";
  const sizeClass = SIZE_CLASSES[size];
  const pixels = SIZE_PIXELS[size];
  // Menyimpan src yang gagal dimuat (bukan boolean) supaya logo baru tetap
  // dicoba tampil ketika host mengganti gambar tanpa me-remount komponen.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const imageSrc = src?.trim() ? src.trim() : null;
  const showImage = Boolean(imageSrc) && failedSrc !== imageSrc;
  // Pratinjau unggahan memakai blob:/data: yang tidak bisa dilewatkan optimizer
  // Next.js, jadi tampilkan apa adanya.
  const isPreviewSrc = imageSrc ? /^(blob|data):/i.test(imageSrc) : false;

  if (imageSrc && showImage) {
    return (
      <Image
        src={imageSrc}
        alt={`Logo ${label}`}
        width={pixels}
        height={pixels}
        loading={priority ? "eager" : "lazy"}
        unoptimized={isPreviewSrc}
        onError={() => setFailedSrc(imageSrc)}
        className={cn("shrink-0 rounded-xl border border-slate-200 object-cover", sizeClass, className)}
      />
    );
  }

  return (
    <span
      role="img"
      aria-label={`Logo default ${label}`}
      title={label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl border border-matchpoin-navy/10 bg-gradient-to-br from-matchpoin-navy to-slate-800 text-matchpoin-tennis",
        sizeClass,
        className
      )}
    >
      <Users className={ICON_CLASSES[size]} strokeWidth={2.2} />
    </span>
  );
}
