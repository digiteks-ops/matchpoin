import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import {
  isReferralCode,
  normalizeReferralCode,
  referralJoinPath,
} from "@/lib/referral/referral-core.mjs";
import { ReferralJoinClient } from "./referral-join-client";

export const dynamic = "force-dynamic";

/**
 * Tautan referral komunitas (`/r/<kode>`).
 *
 * - Halaman ini tidak menulis apa pun saat dirender. Bergabung hanya dijalankan
 *   lewat POST dari komponen klien setelah halaman benar-benar dibuka, sehingga
 *   prefetch tautan tidak pernah membuat keanggotaan.
 * - `?autoJoin=1` hanya dipasang pada tautan yang dibuat dari dasbor host.
 *   Tautan tanpa penanda itu tetap mencatat referral tetapi tidak otomatis
 *   menggabungkan penerimanya.
 * - Tamu diarahkan ke halaman masuk/daftar. Kode referral hanya dibawa ke
 *   pendaftaran untuk tautan host, supaya tautan lain tidak ikut auto-join.
 */
export default async function ReferralJoinPage({
  params,
  searchParams,
}: {
  params: { code: string };
  searchParams?: { autoJoin?: string };
}) {
  const code = normalizeReferralCode(params.code);
  if (!isReferralCode(code)) redirect("/communities");

  const autoJoin = searchParams?.autoJoin === "1";
  const nextPath = referralJoinPath(code, { autoJoin });

  const supabase = createClient();
  const { data: community, error } = await supabase
    .from("communities")
    .select("id, name")
    .ilike("referral_code", code)
    .maybeSingle();

  if (error) {
    logError("referral.join.community", error, { code });
    redirect("/communities");
  }
  if (!community) redirect("/communities");

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Tamu: minta masuk dulu. Halaman login menyediakan tautan daftar yang
  // membawa kode referral dan tujuan kembali ke halaman ini.
  if (!user) {
    const loginParams = new URLSearchParams({ redirectTo: nextPath });
    if (autoJoin) loginParams.set("ref", code);
    redirect(`/login?${loginParams.toString()}`);
  }

  const { data: membership } = await supabase
    .from("community_members")
    .select("status")
    .eq("community_id", community.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (membership?.status === "approved") {
    redirect(`/communities/${community.id}`);
  }

  // Hanya tautan yang dibuat host yang auto-join. Tautan lain cukup diarahkan
  // ke halaman komunitas; pemain dapat mengajukan bergabung secara manual.
  // Anggota yang masih `pending` (atau pernah ditolak) tetap diproses oleh
  // tautan host: komponen klien akan menaikkannya menjadi approved lewat RPC.
  if (!autoJoin) {
    redirect(`/communities/${community.id}`);
  }

  return (
    <ReferralJoinClient
      code={code}
      communityId={community.id}
      communityName={community.name}
    />
  );
}