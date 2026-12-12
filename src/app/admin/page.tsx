import { requirePageRole } from "@/lib/auth/guards";
import { hasRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import {
  ADMIN_ACTIVITY_PAGE_SIZE,
  getAdminDashboard,
  type AdminActivityItem,
  type AdminDashboardStats,
} from "@/lib/supabase/admin-service";
import { parsePageParam } from "@/lib/players/pagination";
import { logError } from "@/lib/errors";
import { getStorageUsage } from "@/lib/storage/usage";
import type { StorageUsage } from "@/lib/storage/usage-types";
import AdminDashboardClient from "./AdminDashboardClient";

export const dynamic = "force-dynamic";

const EMPTY_STATS: AdminDashboardStats = {
  totalUsers: 0,
  activePlayers: 0,
  totalMatches: 0,
  totalTournaments: 0,
  pendingRegistrations: 0,
  confirmedRegistrations: 0,
};

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams?: { activityPage?: string; activityQ?: string };
}) {
  const session = await requirePageRole("admin", "/admin");

  const requestedActivityPage = parsePageParam(searchParams?.activityPage);
  const activityQuery =
    typeof searchParams?.activityQ === "string" ? searchParams.activityQ.trim() : "";

  let stats = EMPTY_STATS;
  let activity: AdminActivityItem[] = [];
  let activityPage = requestedActivityPage;
  let activityPageSize = ADMIN_ACTIVITY_PAGE_SIZE;
  let activityTotal = 0;
  let loadError: string | null = null;
  let loadDetail: string | null = null;

  try {
    const data = await getAdminDashboard({
      activityPage: requestedActivityPage,
      activityQuery,
    });
    stats = data.stats;
    activity = data.activity;
    activityPage = data.activityPage;
    activityPageSize = data.activityPageSize;
    activityTotal = data.activityTotal;
  } catch (error) {
    logError("admin.dashboard", error);
    const message = error instanceof Error ? error.message : "";
    loadDetail = message || null;
    if (/service role is not configured/i.test(message)) {
      loadError =
        "Konfigurasi server admin belum lengkap. Pastikan SUPABASE_SERVICE_ROLE_KEY sudah diset di Vercel lalu redeploy.";
    } else {
      loadError = "Sebagian data admin gagal dimuat. Coba muat ulang halaman ini.";
    }
  }

  let storageUsage: StorageUsage | null = null;
  try {
    const roles = await getUserRoles(session.user.id);
    if (hasRole(roles, "super_admin")) {
      storageUsage = await getStorageUsage();
    }
  } catch (error) {
    logError("admin.dashboard.storage_usage", error);
  }

  return (
    <AdminDashboardClient
      initialStats={stats}
      initialActivity={activity}
      activityPage={activityPage}
      activityPageSize={activityPageSize}
      activityTotal={activityTotal}
      activityQuery={activityQuery}
      errorMessage={loadError}
      errorDetail={loadDetail}
      storageUsage={storageUsage}
    />
  );
}
