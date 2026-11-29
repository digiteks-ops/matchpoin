import { Suspense } from "react";
import { PageSkeleton } from "@/components/ui/page-skeleton";
import LeaderboardClient from "./leaderboard-client";

export const metadata = {
  title: "Leaderboard MATCHPOIN — Peringkat Pemain",
  description:
    "Peringkat pemain MATCHPOIN berdasarkan MatchPoin Rating (MPR), lengkap dengan pencarian pemain.",
};

export default function LeaderboardPage() {
  return (
    <Suspense fallback={<PageSkeleton variant="list" />}>
      <LeaderboardClient />
    </Suspense>
  );
}