import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { syncMatchResultStatus } from "@/lib/services/rating-service";

export const dynamic = "force-dynamic";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function POST(
  _request: Request,
  { params }: { params: { id: string } }
) {
  if (!UUID_PATTERN.test(params.id)) {
    return NextResponse.json({ success: false, synced: false }, { status: 400 });
  }

  const supabase = createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ success: true, synced: false });
  }

  // Audit 2026-12: endpoint ini memicu auto-confirm massal via service role,
  // jadi hanya peserta atau penyelenggara match itu yang boleh memicunya.
  // Tanpa ini, pemain luar bisa memanggil sync untuk match ID arbitrer.
  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ success: true, synced: false });
  }
  const { data: match } = await admin
    .from("matches")
    .select("organizer_id")
    .eq("id", params.id)
    .maybeSingle();
  if (!match) {
    return NextResponse.json({ success: true, synced: false });
  }
  const { data: participation } = await admin
    .from("match_participants")
    .select("user_id")
    .eq("match_id", params.id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (match.organizer_id !== user.id && !participation) {
    return NextResponse.json({ success: true, synced: false });
  }

  try {
    await syncMatchResultStatus(params.id);
    return NextResponse.json({ success: true, synced: true });
  } catch (err) {
    console.error("Sync result error:", err);
    return NextResponse.json({ success: false, synced: false }, { status: 200 });
  }
}