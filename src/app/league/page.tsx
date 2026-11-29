import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function LegacyLeaguePage() {
  redirect("/tournament/daftar");
}