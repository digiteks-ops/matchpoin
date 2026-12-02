"use client";

import { useEffect, useState } from "react";

const SPLASH_KEY = "matchpoin_splash_shown";

/**
 * Layar pembuka singkat untuk aplikasi mobile terpasang (Android / iOS PWA).
 * Menampilkan judul terpusat dengan "MATCHPOIN" di atas dan
 * "Matchmaking and Rating" di bawahnya tanpa tanda hubung.
 */
export function AppSplash() {
  const [phase, setPhase] = useState<"hidden" | "visible" | "fading">("hidden");

  useEffect(() => {
    try {
      const nav = window.navigator as Navigator & { standalone?: boolean };
      const isStandalone =
        window.matchMedia("(display-mode: standalone)").matches ||
        window.matchMedia("(display-mode: fullscreen)").matches ||
        nav.standalone === true;

      if (!isStandalone) return;
      if (window.sessionStorage.getItem(SPLASH_KEY) === "1") return;
      window.sessionStorage.setItem(SPLASH_KEY, "1");

      setPhase("visible");
      const fadeTimer = window.setTimeout(() => setPhase("fading"), 450);
      const hideTimer = window.setTimeout(() => setPhase("hidden"), 750);

      return () => {
        window.clearTimeout(fadeTimer);
        window.clearTimeout(hideTimer);
      };
    } catch {
      return undefined;
    }
  }, []);

  if (phase === "hidden") return null;

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#0B1F44] px-6 text-center transition-opacity duration-300 ${
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="mb-4 h-16 w-16">
        <svg viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" className="h-full w-full">
          <rect width="40" height="40" rx="10" fill="#0B1F44" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
          <path
            d="M9 29V13L16.5 24L20 18.5L23.5 24L31 13V29"
            stroke="#FFFFFF"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="20" cy="12" r="5" fill="#A6FF00" />
          <path
            d="M17.5 10C18.5 11.5 18.5 12.5 17.5 14M22.5 10C21.5 11.5 21.5 12.5 22.5 14"
            stroke="#0B1F44"
            strokeWidth="1.1"
            strokeLinecap="round"
          />
          <path
            d="M7 32C15 35 25 35 33 32"
            stroke="#A6FF00"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <div className="flex flex-col items-center text-center">
        <h1 className="font-heading text-2xl font-extrabold tracking-tight text-white">
          MATCH<span className="text-[#A6FF00]">POIN</span>
        </h1>
        <p className="mt-1.5 text-xs font-medium tracking-wide text-slate-300">
          Matchmaking and Rating
        </p>
      </div>
    </div>
  );
}
