import { redirect } from "next/navigation";

/**
 * Satu pintu pembuatan pertandingan untuk host maupun pemain: /matches/new.
 * Alamat lama tetap hidup sebagai pengalihan agar tautan/bookmark tidak 404.
 */
export default function HostNewMatchPage() {
  redirect("/matches/new");
}