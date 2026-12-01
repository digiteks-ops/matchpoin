import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  addCommunityPlayersToMatch,
  listCommunityPlayersForMatch,
} from "@/lib/services/match-service";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";

/** Anggota komunitas pertandingan yang dapat ditambahkan (khusus penyelenggara). */
export async function GET(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk melihat anggota komunitas." },
      { status: 401 }
    );
  }

  try {
    const result = await listCommunityPlayersForMatch(params.id, user.id);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("match.community.list", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Gagal memuat anggota komunitas.",
      },
      { status: 400 }
    );
  }
}

/** Tambahkan anggota komunitas sebagai pemain terkonfirmasi (khusus penyelenggara). */
export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Masuk untuk menambahkan pemain." },
      { status: 401 }
    );
  }

  let body: { userIds?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const userIds = Array.isArray(body.userIds)
    ? body.userIds.filter((id): id is string => typeof id === "string")
    : [];
  if (userIds.length === 0) {
    return NextResponse.json(
      { success: false, message: "Pilih minimal satu pemain komunitas." },
      { status: 400 }
    );
  }

  try {
    const result = await addCommunityPlayersToMatch(params.id, user.id, userIds);
    return NextResponse.json({
      success: true,
      message: `${result.added} pemain komunitas ditambahkan.`,
      ...result,
    });
  } catch (error) {
    logError("match.community.add", error, { matchId: params.id, userId: user.id });
    return NextResponse.json(
      {
        success: false,
        message: error instanceof Error ? error.message : "Gagal menambahkan pemain komunitas.",
      },
      { status: 400 }
    );
  }
}
