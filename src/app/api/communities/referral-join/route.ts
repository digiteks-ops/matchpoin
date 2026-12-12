import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  isReferralCode,
  normalizeReferralCode,
} from "@/lib/referral/referral-core.mjs";

export const dynamic = "force-dynamic";

interface Payload {
  code?: unknown;
}

/**
 * Auto-join dari tautan referral yang dibuat dasbor host.
 *
 * Dipanggil lewat POST dari komponen klien setelah halaman dibuka, bukan saat
 * render server, sehingga prefetch tautan tidak membuat keanggotaan. RPC
 * `record_community_referral` adalah jalur tepercaya yang sudah dipakai saat
 * pendaftaran: ia mencatat atribusi referral dan menambahkan anggota dengan
 * status approved.
 */
export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { success: false, message: "Anda harus masuk terlebih dahulu." },
      { status: 401 }
    );
  }

  // Rate limit (audit Phase 1): cegah spam auto-join dari tautan referral.
  const limited = await enforceRateLimit(`referral-join:${user.id}`, 10, 600);
  if (limited) return limited;

  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const code = normalizeReferralCode(payload.code);
  if (!isReferralCode(code)) {
    return NextResponse.json(
      { success: false, message: "Kode referral tidak valid." },
      { status: 400 }
    );
  }

  const { data: community, error: communityError } = await supabase
    .from("communities")
    .select("id, admin_id, referral_code")
    .ilike("referral_code", code)
    .maybeSingle();

  if (communityError) {
    logError("referral.join.community", communityError, { code, userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal memuat komunitas." },
      { status: 400 }
    );
  }
  if (!community) {
    return NextResponse.json(
      { success: false, message: "Komunitas tidak ditemukan." },
      { status: 404 }
    );
  }

  // Host tidak perlu menjadi anggota barisnya sendiri.
  if (community.admin_id === user.id) {
    return NextResponse.json({ success: true, communityId: community.id, joined: false });
  }

  const { data: existing, error: membershipError } = await supabase
    .from("community_members")
    .select("id, status")
    .eq("community_id", community.id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (membershipError) {
    logError("referral.join.membership", membershipError, {
      code,
      userId: user.id,
      communityId: community.id,
    });
    return NextResponse.json(
      { success: false, message: "Gagal memuat status keanggotaan." },
      { status: 400 }
    );
  }

  if (existing?.status === "approved") {
    return NextResponse.json({ success: true, communityId: community.id, joined: false });
  }

  // Permintaan lama yang masih pending atau pernah ditolak diganti oleh
  // keanggotaan approved dari tautan host. RLS mengizinkan pemain menghapus
  // barisnya sendiri.
  if (existing) {
    const { error: deleteError } = await supabase
      .from("community_members")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", user.id);
    if (deleteError) {
      logError("referral.join.reset", deleteError, {
        code,
        userId: user.id,
        communityId: community.id,
      });
      return NextResponse.json(
        { success: false, message: "Gagal memperbarui keanggotaan komunitas." },
        { status: 400 }
      );
    }
  }

  const { error: joinError } = await supabase.rpc("record_community_referral", {
    p_user_id: user.id,
    p_code: code,
  });

  if (joinError) {
    logError("referral.join.rpc", joinError, {
      code,
      userId: user.id,
      communityId: community.id,
    });
    return NextResponse.json(
      { success: false, message: "Gagal bergabung ke komunitas. Coba lagi." },
      { status: 400 }
    );
  }

  return NextResponse.json({ success: true, communityId: community.id, joined: true });
}