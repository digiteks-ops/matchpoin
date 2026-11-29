import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** Status preferensi WhatsApp pemain yang sedang masuk. */
export async function GET() {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ success: false, message: "Harus login." }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("users")
    .select("wa_opt_out")
    .eq("id", user.id)
    .maybeSingle();
  if (error) {
    logError("profile.whatsapp_opt_out.get", error, { userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal memuat preferensi WhatsApp." },
      { status: 500 }
    );
  }
  return NextResponse.json({
    success: true,
    optOut: Boolean((data as { wa_opt_out?: boolean } | null)?.wa_opt_out),
  });
}

/** Ubah preferensi "Terima undangan & notifikasi WhatsApp". */
export async function POST(request: Request) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ success: false, message: "Harus login." }, { status: 401 });
  }

  let body: { optOut?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }
  if (typeof body.optOut !== "boolean") {
    return NextResponse.json(
      { success: false, message: "Nilai preferensi tidak valid." },
      { status: 400 }
    );
  }

  const { error } = await supabase
    .from("users")
    .update({ wa_opt_out: body.optOut })
    .eq("id", user.id);
  if (error) {
    logError("profile.whatsapp_opt_out.update", error, { userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan preferensi WhatsApp." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    success: true,
    optOut: body.optOut,
    message: body.optOut
      ? "Anda tidak akan menerima undangan atau notifikasi WhatsApp."
      : "Anda akan menerima undangan dan notifikasi WhatsApp.",
  });
}
