import nextDynamic from "next/dynamic";
import { requirePageRole } from "@/lib/auth/guards";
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
  await requirePageRole("admin", "/admin/settings");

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
    />
  );
}

