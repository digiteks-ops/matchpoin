import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requestJoinCommunity } from "@/lib/supabase/community-service";
import { logError } from "@/lib/errors";
import {
  isReferralCode,
  normalizeReferralCode,
} from "@/lib/referral/referral-core.mjs";

export const dynamic = "force-dynamic";

/**
 * Tautan referral yang dibagikan host (`/r/<kode>`).
 *
 * - Pemain yang sudah punya akun langsung mengajukan bergabung ke komunitas
 *   milik host pemilik kode.
 * - Pemain baru diarahkan ke halaman masuk/daftar. Pendaftaran dengan kode
 *   referral otomatis menambahkan mereka sebagai anggota komunitas, lalu
 *   halaman ini mengarahkan ke komunitas tersebut.
 */
export default async function ReferralJoinPage({
  params,
}: {
  params: { code: string };
}) {
  const code = normalizeReferralCode(params.code);
  if (!isReferralCode(code)) redirect("/communities");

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
    const nextPath = `/r/${encodeURIComponent(code)}`;
    redirect(
      `/login?redirectTo=${encodeURIComponent(nextPath)}&ref=${encodeURIComponent(code)}`
    );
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
  if (membership?.status === "pending") {
    redirect(`/communities/${community.id}`);
  }

  try {
    await requestJoinCommunity(user.id, community.id);
  } catch (joinError) {
    // Sudah anggota/permintaan menunggu atau host sendiri bukan kegagalan
    // navigasi: tetap arahkan ke halaman komunitas yang menampilkan statusnya.
    logError("referral.join.request", joinError, {
      communityId: community.id,
      userId: user.id,
    });
  }

  redirect(`/communities/${community.id}`);
}
