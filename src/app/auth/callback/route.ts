import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensurePlayerRecordsServer, recordLastSeenServer } from "@/lib/services/player-sync";
import { EMAIL_VERIFICATION_PATH, PASSWORD_RECOVERY_PATH } from "@/lib/auth/callback-url.mjs";
import {
  isReferralCode,
  normalizeReferralCode,
} from "@/lib/referral/referral-core.mjs";
import { normalizeWhatsappNumber } from "@/lib/notifications/whatsapp-core.mjs";
import { normalizeAvatarUrl } from "@/lib/profile/avatar-core.mjs";

export const dynamic = "force-dynamic";

const ERROR_CODES: Record<string, string> = {
  access_denied: "oauth_denied",
  server_error: "oauth_failed",
  temporarily_unavailable: "oauth_failed",
};

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  const next = searchParams.get("next") || "/player";
  const providerError = searchParams.get("error") || searchParams.get("error_code");

  const safeNextPath = next.startsWith("/") && !next.startsWith("//") ? next : "/player";
  const isRecoveryRequest =
    safeNextPath === PASSWORD_RECOVERY_PATH || searchParams.get("type") === "recovery";

  // The provider can return an error before any code is issued (user denied
  // consent, provider outage, invalid redirect URI).
  if (providerError) {
    // Tautan pemulihan yang kedaluwarsa juga sampai ke sini dengan
    // error=access_denied. Jangan tampilkan pesan "gagal masuk dengan
    // penyedia" untuk konteks reset kata sandi.
    if (isRecoveryRequest) {
      return NextResponse.redirect(`${origin}${PASSWORD_RECOVERY_PATH}?error=expired`);
    }
    const mapped = ERROR_CODES[providerError] ?? "oauth_failed";
    return NextResponse.redirect(`${origin}/login?error=${mapped}`);
  }

  // Supabase mengirim tautan verifikasi email dan pemulihan kata sandi sebagai
  // fragment: /auth/callback?next=/player#access_token=...&type=signup
  // Fragment tidak pernah sampai ke server, jadi di sini `code` memang kosong.
  // Jangan dilempar ke /login sebagai error — teruskan ke halaman tujuan dan
  // biarkan supabase-js menukar token dari fragment di browser.
  if (!code) {
    if (safeNextPath === PASSWORD_RECOVERY_PATH) {
      return NextResponse.redirect(`${origin}${PASSWORD_RECOVERY_PATH}`);
    }
    // Tautan verifikasi email mendarat di sini tanpa `code`. Halaman /auth/verify
    // menukar token fragment menjadi sesi lalu meneruskan ke `next`. Sebelumnya
    // pemain sah melihat "Proses masuk tidak selesai" padahal emailnya valid.
    return NextResponse.redirect(
      `${origin}${EMAIL_VERIFICATION_PATH}?next=${encodeURIComponent(safeNextPath)}`
    );
  }

  const supabase = createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    console.error("OAuth callback error:", error?.message);
    // Tautan pemulihan kata sandi juga melewati route ini. Pesan "gagal masuk
    // dengan penyedia" menyesatkan di konteks itu, jadi arahkan ke halaman
    // reset dengan keterangan tautan kedaluwarsa.
    if (isRecoveryRequest) {
      return NextResponse.redirect(`${origin}${PASSWORD_RECOVERY_PATH}?error=expired`);
    }
    return NextResponse.redirect(`${origin}/login?error=oauth_failed`);
  }

  // Some Google accounts do not share an email (rare, e.g. restricted
  // Workspace). Sign out so the half-created session cannot be used silently,
  // and ask the player to register with email instead.
  if (!data.user.email) {
    await supabase.auth.signOut();
    return NextResponse.redirect(`${origin}/login?error=email_missing`);
  }

  try {
    const fullName =
      (data.user.user_metadata?.full_name as string | undefined) ||
      (data.user.user_metadata?.name as string | undefined);
    // Level awal (bila dipilih saat mendaftar) menjadi jangkar MPR; tanpa
    // level, rating default 3000 dan halaman /pilih-kategori menetapkannya.
    await ensurePlayerRecordsServer(data.user.id, data.user.email, fullName);
  } catch (err) {
    console.error("OAuth player sync error:", err);
  }

  const createdAt = data.user.created_at
    ? new Date(data.user.created_at).getTime()
    : 0;
  const isNewAccount = createdAt > 0 && Date.now() - createdAt < 5 * 60 * 1000;

  // Akun baru dari Google belum melewati formulir pendaftaran: belum ada
  // pilihan Pemain/Host maupun kategori + MPR awal. Arahkan ke onboarding
  // sebelum halaman tujuan agar datanya lengkap seperti pendaftaran email.
  let needsOnboarding = false;
  if (isNewAccount) {
    try {
      const admin = createAdminClient();
      if (admin) {
        const { data: rating } = await admin
          .from("player_ratings")
          .select("starting_rating_set_at")
          .eq("user_id", data.user.id)
          .maybeSingle();
        needsOnboarding = !rating?.starting_rating_set_at;
      }
    } catch (err) {
      console.error("OAuth onboarding check error:", err);
    }
  }

  // Foto dari penyedia OAuth disalin ke `users.avatar_url` bila kolom itu masih
  // kosong. Tanpa ini, halaman profil (yang hanya membaca tabel `users`) tidak
  // pernah menampilkan foto akun Google, sementara navbar memakai metadata
  // sebagai cadangan — tampilan jadi tidak konsisten.
  try {
    const admin = createAdminClient();
    const oauthAvatar =
      normalizeAvatarUrl(data.user.user_metadata?.picture) ??
      normalizeAvatarUrl(data.user.user_metadata?.avatar_url);
    if (admin && oauthAvatar) {
      const { data: account } = await admin
        .from("users")
        .select("avatar_url")
        .eq("id", data.user.id)
        .maybeSingle();
      if (account && !account.avatar_url) {
        const { error: avatarError } = await admin
          .from("users")
          .update({ avatar_url: oauthAvatar })
          .eq("id", data.user.id);
        if (avatarError) {
          console.error("OAuth avatar sync error:", avatarError.message);
        }
      }
    }
  } catch (err) {
    console.error("OAuth avatar sync error:", err);
  }

  // OAuth dan tautan verifikasi email tidak melewati formulir pendaftaran lagi
  // di titik ini, jadi referral dan nomor WhatsApp dibaca dari metadata akun
  // (plus `ref` pada tautan OAuth) sebagai jalur cadangan trigger database.
  const metadata = (data.user.user_metadata ?? {}) as Record<string, unknown>;
  const metadataReferral =
    typeof metadata.referral_code === "string" ? metadata.referral_code : "";
  const referralCode = normalizeReferralCode(
    searchParams.get("ref") ?? metadataReferral
  );
  if (referralCode && isReferralCode(referralCode)) {
    try {
      const admin = createAdminClient();
      if (admin) {
        const { error: referralError } = await admin.rpc(
          "record_community_referral",
          { p_user_id: data.user.id, p_code: referralCode }
        );
        if (referralError) {
          console.error("OAuth referral error:", referralError.message);
        }
      }
    } catch (err) {
      console.error("OAuth referral error:", err);
    }
  }

  const signupWhatsapp = normalizeWhatsappNumber(
    typeof metadata.whatsapp_number === "string"
      ? metadata.whatsapp_number
      : typeof metadata.phone === "string"
        ? metadata.phone
        : ""
  );

  // Nomor WhatsApp wajib. Akun baru (OAuth maupun hasil verifikasi email) yang
  // belum punya nomor disalin dari metadata pendaftaran, lalu diarahkan ke
  // formulir profil bila nomor itu tetap tidak tersedia.
  let needsWhatsapp = false;
  if (isNewAccount) {
    try {
      const admin = createAdminClient();
      if (admin) {
        const { data: account } = await admin
          .from("users")
          .select("phone")
          .eq("id", data.user.id)
          .maybeSingle();
        let phone = account?.phone ?? null;
        if (!phone && signupWhatsapp) {
          const { error: phoneError } = await admin
            .from("users")
            .update({ phone: signupWhatsapp })
            .eq("id", data.user.id);
          if (phoneError) {
            console.error("OAuth WhatsApp sync error:", phoneError.message);
          } else {
            phone = signupWhatsapp;
          }
        }
        needsWhatsapp = !phone;
      }
    } catch (err) {
      console.error("OAuth WhatsApp check error:", err);
    }
  }

  // Catat "terakhir login" untuk direktori pemain (/players). Best effort, dan
  // dijalankan setelah baris profil dibuat agar tidak ada yang terlewat.
  try {
    await recordLastSeenServer(data.user.id);
  } catch (err) {
    console.error("OAuth last-seen error:", err);
  }

  if (needsOnboarding) {
    return NextResponse.redirect(
      `${origin}/pilih-kategori?next=${encodeURIComponent(safeNextPath)}`
    );
  }

  if (needsWhatsapp) {
    return NextResponse.redirect(
      `${origin}/profile/edit?required=phone&next=${encodeURIComponent(safeNextPath)}`
    );
  }

  return NextResponse.redirect(`${origin}${safeNextPath}`);
}
