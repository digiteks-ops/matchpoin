import type { MetadataRoute } from "next";
import { absoluteUrl } from "@/lib/site-config";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["", "/login", "/register", "/matches", "/tournaments", "/players", "/leaderboard", "/communities", "/league", "/privacy", "/terms"];
  return routes.map((route) => ({
    url: absoluteUrl(route),
    changeFrequency: route === "" || route === "/leaderboard" ? "daily" : "weekly",
    priority: route === "" ? 1 : route === "/tournaments" || route === "/matches" ? 0.8 : 0.5,
  }));
}