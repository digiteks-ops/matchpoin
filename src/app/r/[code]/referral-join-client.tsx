"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { ERROR_GENERIC, ERROR_NETWORK, isOffline, logError } from "@/lib/errors";
import { AlertCircle, Loader2, UserPlus } from "lucide-react";

interface ReferralJoinClientProps {
  code: string;
  communityId: string;
  communityName: string;
}

/**
 * Auto-join untuk tautan referral yang dibuat dari dasbor host.
 *
 * Aksi dijalankan setelah hidrasi, bukan saat server merender halaman. Prefetch
 * tautan oleh browser hanya mengambil payload RSC sehingga tidak pernah memicu
 * keanggotaan tanpa kunjungan nyata.
 */
export function ReferralJoinClient({
  code,
  communityId,
  communityName,
}: ReferralJoinClientProps) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function join() {
      if (isOffline()) {
        setError(ERROR_NETWORK);
        return;
      }

      try {
        const response = await fetch("/api/communities/referral-join", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code }),
        });
        const json = (await response.json().catch(() => ({}))) as {
          success?: boolean;
          communityId?: string;
          message?: string;
        };

        if (cancelled) return;

        if (!response.ok || json.success === false) {
          setError(json.message || ERROR_GENERIC);
          return;
        }

        router.replace(`/communities/${json.communityId ?? communityId}`);
        router.refresh();
      } catch (err) {
        if (cancelled) return;
        logError("referral.join.ui", err, { communityId, code });
        setError(isOffline() ? ERROR_NETWORK : ERROR_GENERIC);
      }
    }

    void join();
    return () => {
      cancelled = true;
    };
  }, [code, communityId, router]);

  return (
    <div className="flex flex-1 items-center justify-center bg-court p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-line bg-paper p-6 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-win-tint text-win">
          {error ? (
            <AlertCircle className="h-6 w-6 text-danger" aria-hidden />
          ) : (
            <UserPlus className="h-6 w-6" aria-hidden />
          )}
        </div>
        <h1 className="mt-4 font-heading text-xl font-extrabold text-ink">
          {error ? "Gagal Bergabung" : "Bergabung ke Komunitas"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          {error
            ? error
            : `Menghubungkan akun Anda ke ${communityName}. Sebentar lagi Anda akan diarahkan ke halaman komunitas.`}
        </p>

        {error ? (
          <div className="mt-5 flex flex-col gap-2">
            <Link href={`/communities/${communityId}`}>
              <Button variant="tennis" className="w-full gap-1.5 font-bold text-matchpoin-navy">
                Buka Halaman Komunitas
              </Button>
            </Link>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => window.location.reload()}
            >
              Coba Lagi
            </Button>
          </div>
        ) : (
          <p className="mt-5 flex items-center justify-center gap-2 text-xs font-medium text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Memproses keanggotaan...
          </p>
        )}
      </div>
    </div>
  );
}