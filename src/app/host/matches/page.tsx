import { redirect } from "next/navigation";

/**
 * Alamat lama hub pertandingan host. Isinya sudah dipindahkan ke dasbor host
 * (/host) supaya host hanya punya satu tempat untuk mengelola pertandingan.
 */
export default function HostMatchesPage() {
  redirect("/host");
}