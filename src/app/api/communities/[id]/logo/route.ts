import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  CommunityError,
  removeCommunityLogo,
  setCommunityLogo,
} from "@/lib/supabase/community-service";

interface Payload {
  objectKey?: unknown;
}

function logoError(error: unknown, fallback: string) {
  return NextResponse.json(
    {
      success: false,
      message: error instanceof CommunityError ? error.message : fallback,
    },
    { status: 400 }
  );
}

export async function POST(
  request: Request,
  { params }: { params: { id: string } }
) {
  const guard = await requireApiRole("host");
  if (guard instanceof NextResponse) return guard;

  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const objectKey =
    typeof payload.objectKey === "string" ? payload.objectKey.trim() : "";
  if (!objectKey) {
    return NextResponse.json(
      { success: false, message: "File logo tidak valid." },
      { status: 400 }
    );
  }

  try {
    const result = await setCommunityLogo(
      guard.session.user.id,
      params.id,
      objectKey
    );
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    logError("communities.logo.set", error, {
      userId: guard.session.user.id,
      communityId: params.id,
    });
    return logoError(error, "Logo komunitas gagal disimpan. Coba lagi.");
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const guard = await requireApiRole("host");
  if (guard instanceof NextResponse) return guard;

  try {
    await removeCommunityLogo(guard.session.user.id, params.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("communities.logo.remove", error, {
      userId: guard.session.user.id,
      communityId: params.id,
    });
    return logoError(error, "Logo komunitas gagal dihapus. Coba lagi.");
  }
}