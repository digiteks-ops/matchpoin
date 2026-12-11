import Link from "next/link";
import { ArrowLeft, CalendarPlus, ClipboardList, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { HostMatchList } from "@/components/matches/host-match-list";
import { requirePageHost } from "@/lib/auth/guards";
import { logError } from "@/lib/errors";
import {
  listHostCreatedMatches,
  type HostMatchRow,
} from "@/lib/services/host-match-list-service";

export const dynamic = "force-dynamic";

// Hub pertandingan host: menautkan ketiga alat manajemen pertandingan
// (buat pertandingan, mexicano, catat hasil) dan daftar pertandingan yang
// dikelola host. Route ini menjawab URL /host/matches yang sebelumnya 404
// (audit 2026-12, P1-7).
const TOOLS = [
  {
    href: "/host/matches/new",
    icon: CalendarPlus,
    title: "Buat Pertandingan",
    description:
      "Buat pertandingan baru: tunggal atau ganda, dengan slot tambahan dan rentang MPR sebagai rekomendasi.",
  },
  {
    href: "/host/matches/mexicano",
    icon: Trophy,
    title: "Mexicano",
    description:
      "Pilih pemain terdaftar, tentukan mode dan total match. Jadwal seimbang dibuat otomatis dari rating, skor tiap match bisa langsung dicatat.",
  },
  {
    href: "/host/matches/record",
    icon: ClipboardList,
    title: "Catat Hasil",
    description:
      "Pilih pemain dari komunitas, isi skor akhir, lalu kirim untuk dikonfirmasi pemain. Hasil yang dicatat host memengaruhi MPR.",
  },
] as const;

export default async function HostMatchesPage() {
  const session = await requirePageHost("/host/matches");

  let hostMatches: HostMatchRow[] = [];
  try {
    hostMatches = await listHostCreatedMatches(session.user.id);
  } catch (error) {
    logError("host.matches.page", error, { hostId: session.user.id });
  }

  return (
    <div className="flex-1 bg-slate-50 py-8 md:py-12">
      <div className="page-shell space-y-6 px-4 sm:px-6">
        <Link
          href="/host"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-matchpoin-navy"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke dashboard host
        </Link>

        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl">
            Pertandingan Host
          </h1>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500 sm:text-sm">
            Kelola pertandingan komunitas Anda: buat jadwal baru, jalankan format
            rotasi, dan catat hasil pertandingan.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {TOOLS.map((tool) => (
            <Card key={tool.href} className="border-slate-200">
              <CardHeader className="space-y-2">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-matchpoin-navy/5 text-matchpoin-navy">
                  <tool.icon className="h-5 w-5" />
                </div>
                <CardTitle className="text-base font-bold text-slate-900">
                  {tool.title}
                </CardTitle>
                <CardDescription className="text-xs leading-relaxed">
                  {tool.description}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Link href={tool.href}>
                  <Button variant="tennis" size="sm" className="text-matchpoin-navy font-bold">
                    Buka
                  </Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>

        <Card className="border-slate-200">
          <CardHeader className="space-y-1">
            <CardTitle className="text-base font-bold text-slate-900">
              Pertandingan yang Anda Buat
            </CardTitle>
            <CardDescription className="text-xs leading-relaxed">
              Kelola pertandingan buatan Anda sendiri. Pertandingan yang belum punya
              hasil dapat dihapus permanen; yang sudah punya hasil harus dibatalkan
              lewat alur admin agar riwayat dan MPR tetap utuh.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <HostMatchList matches={hostMatches} />
          </CardContent>
        </Card>

        <Card className="border-slate-200">
          <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-relaxed text-slate-600">
              Semua pertandingan yang Anda daftarkan atau ikuti — termasuk yang
              menunggu persetujuan dan riwayat lengkap — ada di halaman Pertandingan
              Saya.
            </p>
            <Link href="/matches/mine">
              <Button variant="outline" size="sm" className="text-xs shrink-0">
                Lihat Pertandingan Saya
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
