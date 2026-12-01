import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/supabase-session";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/errors";
import { mprInitialRating } from "@/lib/rating/mpr-core.mjs";

export const dynamic = "force-dynamic";

// Kategori MPR terbaru: hanya novice/beginner/intermediate/advanced yang bisa
// dipilih saat mendaftar. Nilai lama (low-intermediate/upper-intermediate/
// newbie/competitive/expert) tetap diterima agar akun lama tetap valid.
const LEVELS = [
  "novice",
  "beginner",
  "intermediate",
  "advanced",
  "low-intermediate",
  "upper-intermediate",
  "newbie",
  "competitive",
  "expert",
] as const;
type Level = (typeof LEVELS)[number];

function parseLevel(value: unknown): Level | null {
  return typeof value === "string" && (LEVELS as readonly string[]).includes(value)
    ? (value as Level)
    : null;
}

/**
 * Menetapkan MPR awal tepat satu kali. Nilai rating berasal dari kategori yang
 * dipilih (Novice 1.500 … Advanced 4.000, default 1.500). Trigger database
 * menjaga aturan "sekali" lewat player_ratings.starting_rating_set_at.
 */
export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user?.id) {
    return NextResponse.json({ success: false, message: "Harus login." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, message: "Payload tidak valid JSON." },
      { status: 400 }
    );
  }

  const level = parseLevel((payload as { level?: unknown } | null)?.level);
  if (!level) {
    return NextResponse.json(
      { success: false, message: "Kategori awal tidak valid." },
      { status: 400 }
    );
  }

  const supabase = createClient();
  const { data: rating, error: ratingError } = await supabase
    .from("player_ratings")
    .select("matches_played, starting_rating_set_at")
    .eq("user_id", user.id)
    .maybeSingle();

  if (ratingError) {
    logError("starting-level.read", ratingError, { userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal memuat data rating." },
      { status: 500 }
    );
  }

  if (rating?.starting_rating_set_at) {
    return NextResponse.json(
      { success: false, message: "Kategori awal sudah pernah ditetapkan." },
      { status: 409 }
    );
  }

  if (rating && rating.matches_played > 0) {
    return NextResponse.json(
      { success: false, message: "Kategori awal hanya bisa dipilih sebelum pertandingan pertama." },
      { status: 409 }
    );
  }

  const startingRating = mprInitialRating(level);
  const admin = createAdminClient();
  const writer = admin ?? supabase;

  // The profile trigger sets the same value; writing it here as well keeps the
  // rating correct even when the trigger is not installed on an older project.
  const { error: profileError } = await writer.from("player_profiles").upsert(
    { user_id: user.id, self_assessed_level: level },
    { onConflict: "user_id" }
  );
  if (profileError) {
    logError("starting-level.profile", profileError, { userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal menyimpan kategori awal." },
      { status: 500 }
    );
  }

  const { error: updateError } = await writer
    .from("player_ratings")
    .update({
      current_rating: startingRating,
      peak_rating: startingRating,
      initial_rating: startingRating,
      starting_rating_set_at: new Date().toISOString(),
    })
    .eq("user_id", user.id)
    .is("starting_rating_set_at", null)
    .eq("matches_played", 0);

  if (updateError) {
    logError("starting-level.rating", updateError, { userId: user.id });
    return NextResponse.json(
      { success: false, message: "Gagal menetapkan rating awal." },
      { status: 500 }
    );
  }

  return NextResponse.json({ success: true, startingRating });
}