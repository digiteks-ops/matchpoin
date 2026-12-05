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

    return (data ?? []) as unknown[];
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