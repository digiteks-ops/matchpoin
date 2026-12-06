import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui/page-skeleton";
import PlayersDirectoryClient from "./players-client";

export const metadata = {
  title: "Cari Pemain — MATCHPOIN",
  description:
    "Temukan sparring dengan level sepadan di direktori pemain MATCHPOIN.",
};

export default function PlayersDirectoryPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" />}>
      <PlayersDirectoryClient />
    </Suspense>
  );
}