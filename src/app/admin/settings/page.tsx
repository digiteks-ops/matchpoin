import nextDynamic from "next/dynamic";
import { requirePageRole } from "@/lib/auth/guards";
import { hasRole, type AppRole } from "@/lib/auth/roles";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { getAdminSettingsData } from "@/lib/supabase/admin-service";
import { logError } from "@/lib/errors";
import { PageSkeleton } from "@/components/ui/page-skeleton";

const AdminSettingsClient = nextDynamic(() => import("./AdminSettingsClient"), {
  loading: () => <PageSkeleton variant="list" />,
});

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await requirePageRole("admin", "/admin/settings");

  let roles: AppRole[] = [];
  try {
    roles = await getUserRoles(session.user.id);
  } catch (error) {
    logError("admin.settings.roles", error);
  }
  const canDeleteUsers = hasRole(roles, "super_admin");

  const { tab } = await searchParams;
  const activeTab = tab || "overview";

  let data = {
    users: [],
    players: [],
    tournaments: [],
    systemHealth: {},
    matchTotal: 0,
  } as Awaited<ReturnType<typeof getAdminSettingsData>>;

  try {
    data = await getAdminSettingsData("all");
  } catch (error) {
    logError("admin.settings.page", error);
    data = {
      users: [],
      players: [],
      tournaments: [],
      systemHealth: { database: "error" },
      matchTotal: 0,
    };
  }

  return (
    <AdminSettingsClient
      activeTab={activeTab}
      initialUsers={data.users}
      initialPlayers={data.players}
      initialMatchTotal={data.matchTotal}
      initialSystemHealth={data.systemHealth}
      canDeleteUsers={canDeleteUsers}
      currentUserId={session.user.id}
    />
  );
}

