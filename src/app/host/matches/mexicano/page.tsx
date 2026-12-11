import { redirect } from "next/navigation";

/**
 * Scheduler Mexicano mandiri sudah dihapus karena tumpang tindih dengan format
 * Mexicano otomatis di wizard Buat Pertandingan. Alamat lama dialihkan agar
 * tidak menghasilkan 404.
 */
export default function HostMexicanoPage() {
  redirect("/matches/new");
}