import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getUserRoles } from "@/lib/supabase/rbac-service";
import { hasRole } from "@/lib/auth/roles";
import { CreateMatchForm, type CityOption } from "@/components/matches/create-match-form";
import { VALID_CATEGORIES, type MatchCategory } from "@/lib/matches/constants";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ArrowLeft, ShieldAlert, Users } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function NewMatchPage({
  searchParams,
}: {
  searchParams: { invite?: string; category?: string };
}) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const inviteUserId = typeof searchParams.invite === "string" ? searchParams.invite : undefined;
  // Shortcut dari leaderboard liga membawa kategori peserta supaya mode
  // tunggal/ganda langsung sesuai kategori yang diikuti.
  const requestedCategory =
    typeof searchParams.category === "string" ? searchParams.category : undefined;
  const initialCategory =
    requestedCategory && VALID_CATEGORIES.includes(requestedCategory as MatchCategory)
      ? (requestedCategory as MatchCategory)
      : undefined;

  const { data: cities } = await supabase
    .from("cities")
    .select("id, name, province")
    .eq("is_active", true)
    .order("name", { ascending: true });

  let inviteName: string | undefined;
  if (inviteUserId) {
    const { data: profile } = await supabase
      .from("player_profiles")
      .select("display_name")
      .eq("user_id", inviteUserId)
      .maybeSingle();
    inviteName = profile?.display_name ?? undefined;
  }

  const options: CityOption[] = (cities ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    province: c.province,
  }));

  let isAdmin = false;
  let canCreate = false;
  if (user?.id) {
    try {
      const roles = await getUserRoles(user.id);
      isAdmin = hasRole(roles, "admin");
      canCreate = hasRole(roles, "host");
    } catch {
      isAdmin = false;
      canCreate = false;
    }
  }

  // Phase 2: pembuatan pertandingan terbuka hanya untuk host komunitas. Pemain
  // biasa tetap boleh memakai halaman ini untuk menantang satu pemain tertentu
  // (tautan "Undang Bertanding" dari profil/leaderboard membawa `?invite=`).
  if (!canCreate && !inviteUserId) {
    return (
      <div className="flex-1 bg-slate-50 py-8 md:py-12">
        <div className="container mx-auto max-w-3xl space-y-6 px-4 sm:px-6">
          <Link
            href="/matches"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-matchpoin-navy"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Kembali ke Pertandingan
          </Link>

          <Card className="border-slate-200">
            <CardHeader className="pb-3">
              <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100">
                <ShieldAlert className="h-4 w-4 text-slate-600" />
              </div>
              <CardTitle className="text-lg">Hanya Host yang Dapat Membuat Pertandingan</CardTitle>
              <CardDescription className="text-xs leading-relaxed">
                Pertandingan terbuka kini dibuat host komunitas. Sebagai pemain, Anda dapat
                mengajukan slot pada pertandingan terbuka, menerima undangan host, menantang satu
                pemain dari halaman profilnya, atau mengajukan diri menjadi host.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 sm:flex-row">
              <Button asChild variant="tennis" size="sm" className="gap-1.5 font-bold text-matchpoin-navy">
                <Link href="/matches">
                  <Users className="h-3.5 w-3.5" />
                  Cari Pertandingan Terbuka
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="gap-1.5">
                <Link href="/jadi-host">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Ajukan Menjadi Host
                </Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="container mx-auto px-4 sm:px-6 max-w-3xl space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href={inviteUserId ? `/players/${inviteUserId}` : "/matches"}
            className="inline-flex items-center text-xs font-semibold text-slate-600 hover:text-matchpoin-navy gap-1.5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {inviteUserId ? "Kembali ke Profil Pemain" : "Kembali ke Pertandingan"}
          </Link>
          <span className="text-xs text-slate-400">Atur jadwal tandingmu</span>
        </div>

        <div>
          <h1 className="text-3xl font-extrabold font-heading text-slate-900 tracking-tight">
            {inviteUserId ? "Undang Bertanding" : "Buat Pertandingan"}
          </h1>
          <p className="text-slate-600 text-sm mt-1">
            {inviteUserId
              ? "Tentukan jadwal dan lokasi lapangan, lalu undangan dikirim otomatis."
              : "Tentukan kategori, lokasi, dan waktu. Pemain lain dapat melihat dan mengajukan diri."}
          </p>
        </div>

        <CreateMatchForm
          cities={options}
          inviteUserId={inviteUserId}
          inviteName={inviteName}
          initialCategory={initialCategory}
          currentUserId={user?.id ?? ""}
          isAdmin={isAdmin}
        />
      </div>
    </div>
  );
}