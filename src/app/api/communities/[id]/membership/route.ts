import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/supabase-session";
import { logError } from "@/lib/errors";
import {
  CommunityError,
  cancelCommunityJoinRequest,
  leaveCommunity,
  requestJoinCommunity,
  respondToCommunityInvite,
} from "@/lib/supabase/community-service";

interface InviteDecisionPayload {
  action?: unknown;
}

function errorResponse(error: unknown, fallback: string) {
  return NextResponse.json(
    {
      success: false,
      message: error instanceof CommunityError ? error.message : fallback,
    },
    { status: 400 }
  );
}

export async function POST(
  _request: Request,
  { params }: { params: { id: string } }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Anda harus masuk terlebih dahulu." },
      { status: 401 }
    );
  }

  try {
    await requestJoinCommunity(user.id, params.id);
    return NextResponse.json({ success: true, status: "pending" });
  } catch (error) {
    logError("communities.membership.request", error, {
      userId: user.id,
      communityId: params.id,
    });
    return errorResponse(error, "Gagal mengirim permintaan bergabung. Coba lagi.");
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: { id: string } }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Anda harus masuk terlebih dahulu." },
      { status: 401 }
    );
  }

  let payload: InviteDecisionPayload;
  try {
    payload = (await request.json()) as InviteDecisionPayload;
  } catch {
    return NextResponse.json(
      { success: false, message: "Permintaan tidak valid." },
      { status: 400 }
    );
  }

  const action = payload.action;
  if (action !== "accept" && action !== "decline") {
    return NextResponse.json(
      { success: false, message: "Aksi undangan tidak valid." },
      { status: 400 }
    );
  }

  try {
    await respondToCommunityInvite(user.id, params.id, action === "accept");
    return NextResponse.json({
      success: true,
      status: action === "accept" ? "approved" : "none",
    });
  } catch (error) {
    logError("communities.membership.invite", error, {
      userId: user.id,
      communityId: params.id,
      action,
    });
    return errorResponse(
      error,
      action === "accept"
        ? "Gagal menerima undangan komunitas. Coba lagi."
        : "Gagal menolak undangan komunitas. Coba lagi."
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json(
      { success: false, message: "Anda harus masuk terlebih dahulu." },
      { status: 401 }
    );
  }

  const action = new URL(request.url).searchParams.get("action");
  if (action !== "cancel" && action !== "leave") {
    return NextResponse.json(
      { success: false, message: "Aksi keanggotaan tidak valid." },
      { status: 400 }
    );
  }

  try {
    if (action === "cancel") {
      await cancelCommunityJoinRequest(user.id, params.id);
    } else {
      await leaveCommunity(user.id, params.id);
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("communities.membership.delete", error, {
      userId: user.id,
      communityId: params.id,
      action,
    });
    return errorResponse(
      error,
      action === "cancel"
        ? "Gagal membatalkan permintaan bergabung. Coba lagi."
        : "Gagal keluar dari komunitas. Coba lagi."
    );
  }
}