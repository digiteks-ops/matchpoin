import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site-config";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["", "/login", "/register", "/matches", "/tournament", "/tournament/daftar", "/players", "/leaderboard", "/communities", "/privacy", "/terms"];
  return routes.map((route) => ({
    url: absoluteUrl(route),
    changeFrequency: route === "" || route === "/leaderboard" ? "daily" : "weekly",
    priority: route === "" ? 1 : route === "/tournament" || route === "/matches" ? 0.8 : 0.5,
  }));
}