import { unstable_cache } from "next/cache";
import { createPublicClient } from "@/lib/supabase/public";
import { logError } from "@/lib/errors";
import {
  selectScheduleCards,
  type HomeScheduleCard,
} from "@/lib/matches/home-schedule-core.mjs";
import { todayInPlatformTimeZone } from "@/lib/utils";

const SELECT = `
  id,
  title,
  match_date,
  start_time,
  status,
  is_private,
  max_players,
  organizer_id,
  metadata,
  tennis_courts ( name ),
  match_participants ( user_id, is_organizer, team, metadata )
`;

/**
 * Jadwal pertandingan terbuka milik siapa pun, untuk kartu
 * "Jadwal Pertandingan Terdekat" di beranda.
 *
 * Dibaca dengan klien anon (bukan sesi pengunjung) dan di-cache 60 detik:
 * beranda adalah halaman publik yang paling sering dibuka, jadi isinya tidak
 * boleh menambah satu putaran database pada setiap kunjungan. RLS tetap
 * menyaring laga privat.
 *
 * Gagal membaca bukan alasan untuk menjatuhkan beranda: pemanggil menerima
 * daftar kosong dan menampilkan ajakan membuat laga.
 */
/**
 * Melengkapi setiap baris jadwal dengan nama host (pembuat pertandingan).
 *
 * Nama diambil dari view publik `public_players` agar beranda (halaman publik)
 * tidak perlu membaca tabel `users`. Bila nama tidak ditemukan, kartu tetap
 * tampil tanpa nama host.
 */
async function attachOrganizerNames(
  rows: Array<Record<string, unknown>>
): Promise<unknown[]> {
  const organizerIds = Array.from(
    new Set(
      rows
        .map((row) => row.organizer_id)
        .filter((id): id is string => typeof id === "string" && id.length > 0)
    )
  );
  if (organizerIds.length === 0) return rows;

  const supabase = createPublicClient();
  if (!supabase) return rows;

  const { data, error } = await supabase
    .from("public_players")
    .select("user_id, display_name, full_name")
    .in("user_id", organizerIds);

  if (error) {
    // Nama host adalah informasi tambahan; kegagalannya tidak boleh
    // menghapus seluruh jadwal dari beranda.
    logError("home.schedule.organizer", error);
    return rows;
  }

  const nameById = new Map<string, string>();
  for (const row of (data ?? []) as Array<{
    user_id: string;
    display_name: string | null;
    full_name: string | null;
  }>) {
    const name = row.display_name || row.full_name;
    if (name) nameById.set(row.user_id, name);
  }

  return rows.map((row) => ({
    ...row,
    organizer_name:
      typeof row.organizer_id === "string"
        ? nameById.get(row.organizer_id) ?? null
        : null,
  }));
}

const loadUpcomingMatches = unstable_cache(
  async (): Promise<unknown[]> => {
    const supabase = createPublicClient();
    if (!supabase) return [];

    const { data, error } = await supabase
      .from("matches")
      .select(SELECT)
      .in("status", ["open", "full"])
      .gte("match_date", todayInPlatformTimeZone())
      .order("match_date", { ascending: true })
      .order("start_time", { ascending: true })
      .limit(12);

    if (error) {
      logError("home.schedule", error);
      return [];
    }

    const rows = (data ?? []) as Array<Record<string, unknown>>;
    return attachOrganizerNames(rows);
  },
  ["home-upcoming-matches"],
  { revalidate: 60, tags: ["home-schedule"] }
);

export async function getHomeSchedule(limit = 3): Promise<HomeScheduleCard[]> {
  try {
    const matches = await loadUpcomingMatches();
    return selectScheduleCards(matches, { limit, now: new Date() });
  } catch (error) {
    logError("home.schedule.view", error);
    return [];
  }
}