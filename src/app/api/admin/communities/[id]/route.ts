import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  HostRequestError,
  deleteCommunityAsAdmin,
} from "@/lib/supabase/community-host-service";

export const dynamic = "force-dynamic";

/** Super Admin menghapus komunitas yang didaftarkan. */
export async function DELETE(
  request: Request,
  { params }: { params: { id: string } }
) {
  const guard = await requireApiRole("super_admin");
  if (guard instanceof NextResponse) return guard;

  const communityId = params.id?.trim() ?? "";
  if (!communityId) {
    return NextResponse.json(
      { success: false, message: "Komunitas tidak ditemukan." },
      { status: 400 }
    );
  }

  try {
    await deleteCommunityAsAdmin(guard.session.user.id, communityId);
    return NextResponse.json({ success: true });
  } catch (error) {
    logError("admin.communities.delete", error, {
      communityId,
      actorId: guard.session.user.id,
    });
    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof HostRequestError
            ? error.message
            : "Komunitas gagal dihapus. Coba lagi.",
      },
      { status: 400 }
    );
  }
}
