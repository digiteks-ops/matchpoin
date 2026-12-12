"use client";

import React, { useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Logo } from "@/components/layout/logo";
import { createClient } from "@/lib/supabase/client";
import { ensurePlayerRecords, syncSignupWhatsapp } from "@/lib/services/player-service";
import { recordLastSeen } from "@/lib/services/last-seen";
import { mapSignInError } from "@/lib/auth/auth-errors-core.mjs";
import { buildAuthCallbackUrl } from "@/lib/auth/callback-url.mjs";
import {
  isEmailNotConfirmedError,
  mapResendError,
} from "@/lib/auth/resend-core.mjs";
import {
  isReferralCode,
  normalizeReferralCode,
  referralSignupPath,
} from "@/lib/referral/referral-core.mjs";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  oauth_denied: "Anda membatalkan proses masuk dengan penyedia. Silakan coba lagi.",
  oauth_failed: "Gagal masuk dengan penyedia. Silakan coba lagi atau gunakan email.",
  missing_code: "Proses masuk tidak selesai. Silakan coba lagi.",
  email_missing: "Penyedia login tidak memberikan alamat email. Silakan daftar dengan email.",
};

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = searchParams.get("redirectTo") || "/player";
  const queryError = searchParams.get("error");
  const normalizedRef = normalizeReferralCode(searchParams.get("ref"));
  // Bawa referral dari tautan pertandingan ke pendaftaran/OAuth. Tanpa ini,
  // pemain baru yang masuk lewat tautan laga kehilangan atribusi host.
  const referralCode = isReferralCode(normalizedRef) ? normalizedRef : "";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(
    queryError ? AUTH_ERROR_MESSAGES[queryError] ?? "Gagal masuk. Silakan coba lagi." : null
  );
  const [isLoading, setIsLoading] = useState(false);
  // "Email not confirmed" bukan kesalahan pemain, jadi jangan hanya menyuruh
  // memeriksa kotak masuk. Tampilkan tombol kirim ulang tautan verifikasi.
  const [needsVerification, setNeedsVerification] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);

  const safeRedirect = redirectTo.startsWith("/") ? redirectTo : "/player";
  const registerBase = referralSignupPath(referralCode);
  // Pertahankan tujuan awal (mis. detail laga dari tautan share) saat pemain
  // memilih mendaftar, bukan sekadar kembali ke /player.
  const registerHref =
    safeRedirect !== "/player"
      ? `${registerBase}${registerBase.includes("?") ? "&" : "?"}redirectTo=${encodeURIComponent(
          safeRedirect
        )}`
      : registerBase;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setIsLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password: password,
      });

      if (error) {
        setNeedsVerification(isEmailNotConfirmedError(error.message));
        setErrorMessage(mapSignInError(error.message));
        setIsLoading(false);
        return;
      }

      if (data.user) {
        // Ensure player record exists in users, player_profiles, player_ratings
        try {
          await ensurePlayerRecords(data.user.id, data.user.email || email);
          // Jalur cadangan bila trigger pendaftaran belum menyimpan nomor
          // WhatsApp dari metadata signUp.
          await syncSignupWhatsapp(data.user.id);
        } catch (e) {
          console.warn("Player sync on login:", e);
        }

        // Catat "terakhir login" untuk direktori pemain (/players).
        await recordLastSeen(data.user.id, { force: true });

        router.push(safeRedirect);
        router.refresh();
      }
    } catch (err: any) {
      setErrorMessage(mapSignInError(err?.message));
      setIsLoading(false);
    }
  };

  // Kirim ulang tautan verifikasi dari halaman Masuk. Tanpa ini, pemain yang
  // emailnya tidak pernah sampai tidak punya jalan keluar selain mendaftar ulang
  // (yang justru gagal karena emailnya sudah terdaftar).
  const handleResendVerification = async () => {
    if (isResending) return;
    setResendNotice(null);
    setIsResending(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: buildAuthCallbackUrl(window.location.origin, safeRedirect),
        },
      });
      setResendNotice(
        error
          ? mapResendError(error.message)
          : `Tautan verifikasi baru sudah dikirim ke ${email.trim()}. Periksa kotak masuk dan folder Spam.`
      );
    } catch (err: any) {
      setResendNotice(mapResendError(err?.message));
    } finally {
      setIsResending(false);
    }
  };

  return (
    <Card className="w-full max-w-md border-line">
      <CardHeader className="space-y-1 text-center">
        <div className="flex justify-center mb-2">
          <Logo showText={false} />
        </div>
        <CardTitle className="text-xl font-bold font-heading text-ink sm:text-2xl">
          Masuk ke MATCHPOIN
        </CardTitle>
        <CardDescription>
          Gunakan email dan kata sandi akun Anda untuk melanjutkan.
        </CardDescription>
      </CardHeader>

      <form onSubmit={handleLogin}>
        <CardContent className="space-y-4">
          {errorMessage && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{errorMessage}</span>
            </div>
          )}

          {needsVerification && (
            <div className="space-y-2">
              <Button
                type="button"
                variant="outline"
                className="w-full text-xs"
                onClick={handleResendVerification}
                disabled={isResending || !email.trim()}
              >
                {isResending ? "Mengirim ulang..." : "Kirim Ulang Tautan Verifikasi"}
              </Button>
              {resendNotice && (
                <p className="text-[11px] leading-snug text-slate-600">{resendNotice}</p>
              )}
            </div>
          )}

          <OAuthButtons
            redirectTo={safeRedirect}
            mode="signin"
            referralCode={referralCode}
          />

          <div className="space-y-2">
            <Label htmlFor="email">Alamat Email</Label>
            <Input
              id="email"
              type="email"
              placeholder="nama@contoh.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
              disabled={isLoading}
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Kata Sandi</Label>
              <Link
                href="/forgot-password"
                className="text-xs text-matchpoin-navy hover:underline font-medium"
              >
                Lupa kata sandi?
              </Link>
            </div>
            <PasswordInput
              id="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              autoComplete="current-password"
              disabled={isLoading}
            />
          </div>
        </CardContent>

        <CardFooter className="flex flex-col space-y-4">
          <Button
            type="submit"
            className="w-full bg-matchpoin-navy text-white hover:bg-matchpoin-navy/90"
            disabled={isLoading}
          >
            {isLoading ? (
              <span className="flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Memproses...
              </span>
            ) : (
              "Masuk"
            )}
          </Button>

          <div className="text-center text-xs text-slate-500">
            Belum memiliki akun MATCHPOIN?{" "}
            <Link
              href={registerHref}
              className="font-bold text-matchpoin-navy hover:underline"
            >
              Daftar Sekarang
            </Link>
          </div>
        </CardFooter>
      </form>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 bg-court">
      <div className="w-full max-w-md mb-4">
        <Link
          href="/"
          className="inline-flex items-center text-xs font-semibold text-slate-600 hover:text-matchpoin-navy transition-colors gap-1.5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Beranda (Mode Tamu)
        </Link>
      </div>
      <Suspense fallback={<div className="h-96 flex items-center justify-center text-slate-500 text-sm">Memuat form login...</div>}>
        <LoginForm />
      </Suspense>
    </div>
  );
}
