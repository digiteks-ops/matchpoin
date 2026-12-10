"use client";

import React, { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Logo } from "@/components/layout/logo";
import { createClient } from "@/lib/supabase/client";
import { MPR_PLAYER_LEVELS } from "@/lib/rating/mpr-core.mjs";
import type { SkillLevel } from "@/types/database.types";
import { AlertCircle, Loader2, Sparkles } from "lucide-react";

/**
 * Penetapan jangkar MPR awal untuk pemain yang mendaftar lewat OAuth (Google),
 * di mana formulir registrasi tidak sempat menanyakan level. Pemain memilih
 * satu level; rating awal mengikuti level tersebut. Bila jangkar sudah
 * ditetapkan (mis. dari formulir registrasi), halaman hanya menampilkan MPR.
 */
export default function StartingRatingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex-1 flex items-center justify-center p-8 bg-slate-50">
          <div className="flex flex-col items-center gap-3 text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin text-matchpoin-navy" />
            <p className="text-sm font-medium">Memuat...</p>
          </div>
        </div>
      }
    >
      <StartingRatingInfo />
    </Suspense>
  );
}

function StartingRatingInfo() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "/player";
  const safeNext = next.startsWith("/") ? next : "/player";

  const [isChecking, setIsChecking] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [alreadySet, setAlreadySet] = useState(false);
  const [currentRating, setCurrentRating] = useState<number | null>(null);
  const [level, setLevel] = useState<SkillLevel>("novice");
  const [accountRole, setAccountRole] = useState<"player" | "host">("player");

  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          router.replace("/login");
          return;
        }

        const { data: rating } = await supabase
          .from("player_ratings")
          .select("current_rating, matches_played, starting_rating_set_at")
          .eq("user_id", user.id)
          .maybeSingle();

        if (cancelled) return;
        if (rating?.starting_rating_set_at || Number(rating?.matches_played ?? 0) > 0) {
          setAlreadySet(true);
          setCurrentRating(Number(rating?.current_rating ?? 0) || null);
        }
        setIsChecking(false);
      } catch {
        if (!cancelled) setIsChecking(false);
      }
    }

    check();
    return () => {
      cancelled = true;
    };
  }, [router]);

  const handleContinue = () => {
    router.replace(safeNext);
    router.refresh();
  };

  const handleSave = async () => {
    setErrorMessage(null);
    setIsSaving(true);
    try {
      const response = await fetch("/api/profile/starting-level", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ level, role: accountRole }),
      });
      const result = (await response.json()) as {
        success?: boolean;
        message?: string;
        startingRating?: number;
      };
      if (!response.ok || !result.success) {
        setErrorMessage(result.message || "Gagal menetapkan level awal.");
        setIsSaving(false);
        return;
      }
      setCurrentRating(result.startingRating ?? null);
      setAlreadySet(true);
      setIsSaving(false);

      // Nomor WhatsApp tetap wajib untuk akun Google baru; callback OAuth
      // melewati langkah ini karena onboarding ditangani di sini.
      try {
        const supabase = createClient();
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user) {
          const { data: account } = await supabase
            .from("users")
            .select("phone")
            .eq("id", user.id)
            .maybeSingle();
          if (!account?.phone) {
            router.replace(`/profile/edit?required=phone&next=${encodeURIComponent(safeNext)}`);
            router.refresh();
            return;
          }
        }
      } catch {
        // Bila pemeriksaan gagal, lanjut ke tujuan semula.
      }

      router.replace(safeNext);
      router.refresh();
    } catch {
      setErrorMessage("Terjadi kesalahan jaringan. Coba lagi.");
      setIsSaving(false);
    }
  };

  if (isChecking) {
    return (
      <div className="flex-1 flex items-center justify-center p-8 bg-slate-50">
        <div className="flex flex-col items-center gap-3 text-slate-500">
          <Loader2 className="w-8 h-8 animate-spin text-matchpoin-navy" />
          <p className="text-sm font-medium">Memeriksa data akun...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 bg-slate-50">
      <Card className="w-full max-w-lg shadow-md border-slate-200">
        <CardHeader className="space-y-1 text-center">
          <div className="flex justify-center mb-2">
            <Logo showText={false} />
          </div>
          <CardTitle className="text-xl font-bold font-heading text-matchpoin-navy">
            {alreadySet ? "Akun Anda Siap" : "Pilih Level Bermain Anda"}
          </CardTitle>
          <CardDescription>
            {alreadySet
              ? "MPR awal sudah ditetapkan. Kategori dan rating bergerak dari hasil pertandingan."
              : "Lengkapi pendaftaran seperti formulir email: pilih peran, kategori awal, dan MPR awal Anda."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {alreadySet ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="flex items-center justify-between text-sm font-bold text-slate-900">
                MPR saat ini
                <span className="text-matchpoin-navy">
                  {currentRating ? `MPR ${currentRating.toLocaleString("id-ID")}` : "—"}
                </span>
              </p>
              <p className="mt-1 text-[11px] leading-snug text-slate-500">
                MPR hanya berubah dari hasil menang/kalah pertandingan yang sudah
                dikonfirmasi. Skor game tidak memengaruhi MPR.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-xs font-semibold text-slate-700">Daftar Sebagai</p>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                      accountRole === "player"
                        ? "border-matchpoin-navy bg-court ring-1 ring-matchpoin-navy"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="accountRole"
                      value="player"
                      checked={accountRole === "player"}
                      onChange={() => setAccountRole("player")}
                      className="sr-only"
                      disabled={isSaving}
                    />
                    <span className="block text-sm font-bold text-slate-900">Pemain</span>
                    <span className="mt-1 block text-[11px] leading-snug text-slate-500">
                      Bergabung dan bertanding di komunitas.
                    </span>
                  </label>
                  <label
                    className={`cursor-pointer rounded-xl border p-3 transition-colors ${
                      accountRole === "host"
                        ? "border-matchpoin-navy bg-court ring-1 ring-matchpoin-navy"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="accountRole"
                      value="host"
                      checked={accountRole === "host"}
                      onChange={() => setAccountRole("host")}
                      className="sr-only"
                      disabled={isSaving}
                    />
                    <span className="block text-sm font-bold text-slate-900">Host</span>
                    <span className="mt-1 block text-[11px] leading-snug text-slate-500">
                      Kelola komunitas dan buat pertandingan.
                    </span>
                  </label>
                </div>
                {accountRole === "host" && (
                  <p className="text-[11px] leading-snug text-slate-500">
                    Pengajuan host akan ditinjau Super Admin sebelum fitur host aktif.
                  </p>
                )}
              </div>

              <p className="text-xs font-semibold text-slate-700">Kategori Awal &amp; MPR Awal</p>

              <div className="space-y-1.5">
                {MPR_PLAYER_LEVELS.map((option) => (
                  <label
                    key={option.key}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                      level === option.key
                        ? "border-matchpoin-navy bg-slate-50 ring-1 ring-matchpoin-navy"
                        : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <input
                      type="radio"
                      name="level"
                      value={option.key}
                      checked={level === option.key}
                      onChange={() => setLevel(option.key as SkillLevel)}
                      className="mt-0.5"
                      disabled={isSaving}
                    />
                    <span className="flex-1">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {option.labelId}{" "}
                          <span className="font-normal text-slate-400">({option.label})</span>
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-matchpoin-navy">
                          MPR {option.initialRating.toLocaleString("id-ID")}
                        </span>
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                        {option.description}
                      </span>
                    </span>
                  </label>
                ))}
              </div>

              <p className="text-[11px] text-slate-500">
                MPR langsung aktif sejak pertandingan pertama. Kategori mengikuti MPR
                Anda secara otomatis setelah hasil dikonfirmasi.
              </p>
            </>
          )}

          <Button
            type="button"
            variant="tennis"
            className="w-full text-matchpoin-navy font-bold"
            onClick={alreadySet ? handleContinue : handleSave}
            disabled={isSaving}
          >
            {isSaving ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Menyimpan...
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Sparkles className="w-4 h-4" />
                {alreadySet ? "Lanjut ke MATCHPOIN" : "Simpan & Lanjut"}
              </span>
            )}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
