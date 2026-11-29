import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function LegacyMySqlLeaguePage() {
  redirect("/tournament/daftar");
}
