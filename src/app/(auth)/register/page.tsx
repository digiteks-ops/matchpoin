"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from "@/components/ui/card";
import { Logo } from "@/components/layout/logo";
import { createClient } from "@/lib/supabase/client";
import { ensurePlayerRecords } from "@/lib/services/player-service";
import { recordLastSeen } from "@/lib/services/last-seen";
import { mapSignUpError } from "@/lib/auth/auth-errors-core.mjs";
import { buildAuthCallbackUrl } from "@/lib/auth/callback-url.mjs";
import {
  mapResendError,
  resendCooldownRemaining,
} from "@/lib/auth/resend-core.mjs";
import { OAuthButtons } from "@/components/auth/oauth-buttons";
import { MPR_PLAYER_LEVELS } from "@/lib/rating/mpr-core.mjs";
import type { SkillLevel } from "@/types/database.types";
import {
  isReferralCode,
  normalizeReferralCode,
} from "@/lib/referral/referral-core.mjs";
import {
  isValidWhatsappNumber,
  normalizeWhatsappNumber,
} from "@/lib/notifications/whatsapp-core.mjs";
import { AlertCircle, ArrowLeft, Loader2, CheckCircle2, ShieldCheck } from "lucide-react";

// Kategori saat mendaftar menentukan MPR awal (Novice 1.500 … Advanced 4.000).
// Setelah itu kategori dan MPR bergerak mengikuti hasil menang/kalah.

export default function RegisterPage() {
  const router = useRouter();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [accountRole, setAccountRole] = useState<"player" | "host">("player");
  const [referralCode, setReferralCode] = useState("");
  const [redirectTo, setRedirectTo] = useState("/player");
  const [level, setLevel] = useState<SkillLevel>("novice");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const normalized = normalizeReferralCode(params.get("ref"));
    // Kode yang tidak masuk akal diabaikan supaya tautan rusak tidak membuat
    // pendaftaran tercatat ke host yang salah.
    setReferralCode(isReferralCode(normalized) ? normalized : "");

    // Pertahankan tujuan awal (mis. detail pertandingan dari tautan share)
    // setelah pendaftaran/verifikasi email selesai.
    const next = params.get("redirectTo") || "/player";
    setRedirectTo(next.startsWith("/") && !next.startsWith("//") ? next : "/player");
  }, []);

  const loginParams = new URLSearchParams();
  if (redirectTo !== "/player") loginParams.set("redirectTo", redirectTo);
  if (referralCode) loginParams.set("ref", referralCode);
  const loginQuery = loginParams.toString();
  const loginHref = loginQuery ? `/login?${loginQuery}` : "/login";

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);
  const [needsEmailVerification, setNeedsEmailVerification] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  // Email verifikasi bisa tidak sampai (SMTP belum diatur, masuk Spam, atau
  // tautan kedaluwarsa). Tanpa tombol kirim ulang, pemain terjebak: akun sudah
  // dibuat tetapi tidak bisa masuk. Cooldown menjaga kuota email Supabase.
  const [isResending, setIsResending] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);
  const [resendError, setResendError] = useState<string | null>(null);
  const [lastSentAt, setLastSentAt] = useState<number | null>(null);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (!lastSentAt) {
      setCooldown(0);
      return;
    }
    const tick = () => setCooldown(resendCooldownRemaining(lastSentAt));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lastSentAt]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!whatsapp.trim()) {
      setErrorMessage("Nomor WhatsApp wajib diisi.");
      return;
    }
    const normalizedWhatsapp = normalizeWhatsappNumber(whatsapp);
    if (!isValidWhatsappNumber(whatsapp) || !normalizedWhatsapp) {
      setErrorMessage("Format nomor WhatsApp tidak valid. Contoh: 0812xxxxxxxx.");
      return;
    }

    if (password.length === 0) {
      setErrorMessage("Kata sandi tidak boleh kosong.");
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      setErrorMessage("Kata sandi melebihi batas 72 byte (UTF-8).");
      return;
    }

    if (password !== confirmPassword) {
      setErrorMessage("Konfirmasi kata sandi tidak cocok.");
      return;
    }

    setIsLoading(true);

    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password: password,
        options: {
          // Konfirmasi email wajib di proyek live. Tautan verifikasi diarahkan
          // ke callback aplikasi supaya sesi, nomor WhatsApp, dan referral
          // diproses di server (bukan Site URL bawaan Supabase).
          emailRedirectTo: buildAuthCallbackUrl(window.location.origin, redirectTo),
          data: {
            full_name: fullName.trim(),
            role: accountRole,
            whatsapp_number: normalizedWhatsapp,
            starting_level: level,
            ...(referralCode ? { referral_code: referralCode } : {}),
          },
        },
      });

      if (error) {
        setErrorMessage(mapSignUpError(error.message));
        setIsLoading(false);
        return;
      }

      if (data.user) {
        try {
          await ensurePlayerRecords(
            data.user.id,
            data.user.email || email,
            fullName.trim(),
            level
          );
        } catch (e) {
          console.warn("Player sync on register:", e);
        }

        // Jalur cadangan bila trigger database belum diperbarui: simpan nomor
        // WhatsApp dan catat referral setelah sesi aktif. Keduanya best effort;
        // trigger `handle_new_user` tetap menjadi sumber utama.
        if (data.session) {
          try {
            await supabase
              .from("users")
              .update({ phone: normalizedWhatsapp })
              .eq("id", data.user.id);
          } catch (e) {
            console.warn("WhatsApp sync on register:", e);
          }

          if (referralCode) {
            try {
              await supabase.rpc("record_community_referral", {
                p_user_id: data.user.id,
                p_code: referralCode,
              });
            } catch (e) {
              console.warn("Referral sync on register:", e);
            }
          }
        }
      }

      setIsSuccess(true);
      // Tanpa sesi berarti Supabase meminta verifikasi email lebih dulu.
      setNeedsEmailVerification(!data.session);
      setLastSentAt(Date.now());
      setIsLoading(false);

      if (data.session) {
        // Sesi langsung aktif (konfirmasi email nonaktif): catat sebagai login.
        if (data.user) await recordLastSeen(data.user.id, { force: true });
        setTimeout(() => {
          router.push(redirectTo);
          router.refresh();
        }, 1500);
      }
    } catch (err: any) {
      setErrorMessage(mapSignUpError(err?.message));
      setIsLoading(false);
    }
  };

  // Kirim ulang tautan verifikasi. Hanya berguna bila pendaftaran berakhir
  // tanpa sesi (email belum dikonfirmasi).
  const handleResendVerification = async () => {
    if (isResending || cooldown > 0) return;
    setResendError(null);
    setResendNotice(null);
    setIsResending(true);

    try {
      const supabase = createClient();
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: buildAuthCallbackUrl(window.location.origin, redirectTo),
        },
      });

      if (error) {
        setResendError(mapResendError(error.message));
      } else {
        setResendNotice(
          `Tautan verifikasi baru sudah dikirim ke ${email.trim()}. Periksa kotak masuk dan folder Spam.`
        );
        setLastSentAt(Date.now());
      }
    } catch (err: any) {
      setResendError(mapResendError(err?.message));
    } finally {
      setIsResending(false);
    }
  };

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

      <Card className="w-full max-w-md border-line">
        <CardHeader className="space-y-1 text-center">
          <div className="flex justify-center mb-2">
            <Logo showText={false} />
          </div>
          <CardTitle className="text-xl font-bold font-heading text-ink sm:text-2xl">
            Daftar Akun MATCHPOIN
          </CardTitle>
          <CardDescription>
            Buat akun pemain tenis Anda dan mulai terhubung di Makassar.
          </CardDescription>
        </CardHeader>

        {isSuccess ? (
          <CardContent className="space-y-4 pt-2 pb-6 text-center">
            <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h3 className="text-lg font-bold text-slate-900">Pendaftaran Berhasil!</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {needsEmailVerification
                ? "Kami sudah mengirim tautan verifikasi ke email Anda. Buka tautan tersebut untuk mengaktifkan akun, lalu masuk kembali."
                : "Akun Anda telah berhasil dibuat. Anda akan diarahkan ke dasbor."}
            </p>

            {needsEmailVerification && (
              <div className="space-y-2 pt-1 text-left">
                {resendNotice && (
                  <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[11px] text-emerald-800">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    <span>{resendNotice}</span>
                  </div>
                )}
                {resendError && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-[11px] text-red-700">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                    <span>{resendError}</span>
                  </div>
                )}
                <p className="text-[11px] leading-snug text-slate-500">
                  Email belum sampai? Periksa folder <strong>Spam</strong> atau{" "}
                  <strong>Promosi</strong>, lalu minta tautan baru.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full text-xs"
                  onClick={handleResendVerification}
                  disabled={isResending || cooldown > 0}
                >
                  {isResending
                    ? "Mengirim ulang..."
                    : cooldown > 0
                      ? `Kirim ulang dalam ${cooldown} detik`
                      : "Kirim Ulang Tautan Verifikasi"}
                </Button>
              </div>
            )}

            <div className="pt-2">
              <Link href={loginHref}>
                <Button className="w-full bg-matchpoin-navy text-white">
                  Lanjut ke Halaman Masuk
                </Button>
              </Link>
            </div>
          </CardContent>
        ) : (
          <form onSubmit={handleRegister}>
            <CardContent className="space-y-4">
              {errorMessage && (
                <div className="p-3 bg-red-50 border border-red-200 rounded-lg flex items-start gap-2.5 text-xs text-red-700">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {referralCode && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  Anda mendaftar melalui tautan referral host. Kode referral:{" "}
                  <strong className="font-mono">{referralCode}</strong>
                </div>
              )}

              {/* Daftar akun baru. Pemain yang sudah punya akun memakai
                  halaman Masuk (tautan di bawah), bukan formulir ini. */}
              <OAuthButtons
                redirectTo="/pilih-kategori"
                mode="signup"
                referralCode={referralCode}
              />
              <p className="text-center text-[11px] text-slate-500">
                Sudah punya akun?{" "}
                <Link href="/login" className="font-bold text-matchpoin-navy hover:underline">
                  Masuk di sini
                </Link>
              </p>

              <div className="space-y-2">
                <Label htmlFor="fullName">Nama Lengkap</Label>
                <Input
                  id="fullName"
                  type="text"
                  placeholder="Contoh: Andi Pratama"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  disabled={isLoading}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="whatsapp">
                  Nomor WhatsApp <span className="text-red-500">*</span>
                </Label>
                <Input
                  id="whatsapp"
                  type="tel"
                  inputMode="tel"
                  placeholder="0812xxxxxxxx"
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  required
                  autoComplete="tel"
                  disabled={isLoading}
                />
                <p className="text-[11px] leading-snug text-slate-500">
                  Wajib diisi dan aktif. Nomor ini dipakai untuk undangan serta
                  notifikasi pertandingan.
                </p>
              </div>

              <div className="space-y-2">
                <Label>Daftar Sebagai</Label>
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
                      disabled={isLoading}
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
                      disabled={isLoading}
                    />
                    <span className="block text-sm font-bold text-slate-900">Host</span>
                    <span className="mt-1 block text-[11px] leading-snug text-slate-500">
                      Kelola komunitas dan buat pertandingan.
                    </span>
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">
                  Alamat Email <span className="text-rose-600">*</span>
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="nama@contoh.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  disabled={isLoading}
                  aria-describedby="email-verification-note"
                />
                <p
                  id="email-verification-note"
                  className="flex items-start gap-1.5 text-[11px] leading-snug text-slate-500"
                >
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span>
                    <strong className="font-semibold text-slate-700">Wajib diisi.</strong>{" "}
                    Kami mengirim tautan verifikasi ke email ini. Akun baru dapat
                    digunakan setelah email diverifikasi.
                  </span>
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="password">Kata Sandi</Label>
                <PasswordInput
                  id="password"
                  placeholder="Masukkan kata sandi"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  disabled={isLoading}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="confirmPassword">Konfirmasi Kata Sandi</Label>
                <PasswordInput
                  id="confirmPassword"
                  placeholder="Ulangi kata sandi"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  disabled={isLoading}
                />
              </div>

              {/* Kategori awal menentukan MPR awal; kategori berikutnya
                  mengikuti MPR saat ini secara otomatis. */}
              <div className="space-y-2">
                <Label>Kategori Awal &amp; MPR Awal</Label>
                <div className="space-y-1.5">
                  {MPR_PLAYER_LEVELS.map((option) => (
                    <label
                      key={option.key}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                        level === option.key
                          ? "border-matchpoin-navy bg-court ring-1 ring-matchpoin-navy"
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
                        disabled={isLoading}
                      />
                      <span className="flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            {option.labelId}{" "}
                            <span className="font-normal text-slate-400">
                              ({option.label})
                            </span>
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
                <p className="text-[11px] leading-snug text-slate-500">
                  Kategori ini menentukan MPR awal Anda. Setelah itu MPR hanya berubah
                  dari hasil menang/kalah setiap pertandingan yang dikonfirmasi.
                </p>
              </div>
            </CardContent>

            <CardFooter className="flex flex-col space-y-4">
              <Button
                type="submit"
                variant="tennis"
                className="w-full text-matchpoin-navy font-bold"
                disabled={isLoading}
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Mendaftarkan Akun...
                  </span>
                ) : (
                  "Daftar Sekarang"
                )}
              </Button>

              <div className="text-center text-xs text-slate-500">
                Sudah memiliki akun MATCHPOIN?{" "}
                <Link
                  href={loginHref}
                  className="font-bold text-matchpoin-navy hover:underline"
                >
                  Masuk di Sini
                </Link>
              </div>
            </CardFooter>
          </form>
        )}
      </Card>
    </div>
  );
}
