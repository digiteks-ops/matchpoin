"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/layout/logo";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { createClient } from "@/lib/supabase/client";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";

/**
 * Pendaratan tautan verifikasi email.
 *
 * Supabase mengirim hasil verifikasi dalam dua bentuk berbeda:
 *
 *   /auth/callback?next=/player&code=...        (alur PKCE)
 *   /auth/callback?next=/player#access_token=... (fragment)
 *
 * Fragment tidak pernah sampai ke server, jadi route `/auth/callback` melihat
 * `code` kosong dan dulu melempar pemain ke `/login?error=missing_code`
 * ("Proses masuk tidak selesai") walaupun tautannya sah. Halaman ini menerima
 * kedua bentuk tersebut, membiarkan supabase-js menukar tokennya di browser
 * (detectSessionInUrl), lalu meneruskan pemain ke tujuan semula.
 *
 * Halaman ini juga menangani kasus tautan dibuka di perangkat/browser lain:
 * `code_verifier` PKCE tersimpan di browser pendaftar, sehingga penukaran bisa
 * gagal. Pesannya dibuat jelas agar pemain tahu harus masuk dari browser yang
 * sama atau meminta tautan baru.
 */
export default function VerifyEmailPage() {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 bg-court">
      <Suspense
        fallback={
          <div className="flex flex-col items-center gap-3 text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin text-matchpoin-navy" />
            <p className="text-sm font-medium">Memverifikasi tautan...</p>
          </div>
        }
      >
        <VerifyEmailCard />
      </Suspense>
    </div>
  );
}

function VerifyEmailCard() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawNext = searchParams.get("next") || "/player";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/player";

  const [state, setState] = useState<"checking" | "ready" | "invalid">("checking");

  useEffect(() => {
    let cancelled = false;
    let settled = false;
    const supabase = createClient();

    const hash = window.location.hash;
    // Tautan kedaluwarsa/sudah dipakai datang sebagai
    // #error=access_denied&error_code=otp_expired&...
    const hashHasError = /(^#|&)(error|error_code|error_description)=/.test(hash);
    const hasFragmentToken = /(access_token|refresh_token)=/.test(hash);
    const hasCode = Boolean(searchParams.get("code"));

    if (hashHasError) {
      setState("invalid");
      return;
    }

    async function finish() {
      if (cancelled || settled) return;
      const { data } = await supabase.auth.getSession();
      if (cancelled || settled) return;
      if (data.session) {
        settled = true;
        setState("ready");
        // Bersihkan token dari address bar sebelum berpindah halaman.
        if (window.location.hash) {
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
        router.replace(next);
        router.refresh();
      } else if (!hasFragmentToken && !hasCode) {
        setState("invalid");
      }
    }

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (cancelled || settled || !session) return;
      settled = true;
      setState("ready");
      router.replace(next);
      router.refresh();
    });

    // Token di fragment ditukar secara asinkron; beri waktu sebelum
    // menyimpulkan tautan tidak valid.
    const fallback = setTimeout(finish, hasFragmentToken ? 4000 : 1200);
    finish();

    return () => {
      cancelled = true;
      clearTimeout(fallback);
      subscription.unsubscribe();
    };
  }, [next, router, searchParams]);

  return (
    <Card className="w-full max-w-md border-line">
      <CardHeader className="space-y-1 text-center">
        <div className="flex justify-center mb-2">
          <Logo showText={false} />
        </div>
        <CardTitle className="text-2xl font-bold font-heading text-ink">
          Verifikasi Email
        </CardTitle>
        <CardDescription>Menghubungkan tautan verifikasi dengan akun Anda.</CardDescription>
      </CardHeader>

      {state === "checking" ? (
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-matchpoin-navy" />
          <p className="text-xs text-slate-500">Memverifikasi tautan email...</p>
        </CardContent>
      ) : state === "ready" ? (
        <CardContent className="space-y-4 pt-2 pb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
            <CheckCircle2 className="h-7 w-7" />
          </div>
          <h3 className="text-lg font-bold text-slate-900">Email Terverifikasi</h3>
          <p className="text-xs leading-relaxed text-slate-600">
            Akun Anda sudah aktif. Mengalihkan ke halaman berikutnya...
          </p>
          <Link href={next}>
            <Button className="w-full bg-matchpoin-navy text-white">Lanjutkan</Button>
          </Link>
        </CardContent>
      ) : (
        <CardContent className="space-y-4 pt-2 pb-6 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600">
            <AlertCircle className="h-7 w-7" />
          </div>
          <h3 className="text-lg font-bold text-slate-900">Tautan Tidak Valid</h3>
          <p className="text-xs leading-relaxed text-slate-600">
            Tautan verifikasi sudah kedaluwarsa atau sudah pernah dipakai. Bila Anda
            mendaftar di perangkat lain, buka tautannya di perangkat tersebut — atau
            masuk lalu minta tautan verifikasi baru.
          </p>
          <div className="space-y-2 pt-2">
            <Link href="/login">
              <Button className="w-full bg-matchpoin-navy text-white">
                Masuk &amp; Kirim Ulang Verifikasi
              </Button>
            </Link>
            <Link href="/register">
              <Button variant="outline" className="w-full">
                Daftar Ulang
              </Button>
            </Link>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
