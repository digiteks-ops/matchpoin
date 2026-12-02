"use client";

import dynamic from "next/dynamic";

/**
 * Tombol "Add to Home Screen" dimuat setelah hidrasi.
 *
 * Komponennya membaca matchMedia + localStorage dan memasang listener
 * `beforeinstallprompt`, jadi dipisah dari bundel awal halaman. Event itu
 * sendiri sudah ditangkap lebih dulu oleh skrip kecil di `layout.tsx`, jadi
 * tidak ada tawaran pasang yang hilang selama komponen diunduh.
 */
const InstallPrompt = dynamic(
  () => import("./install-prompt").then((mod) => mod.InstallPrompt),
  { ssr: false }
);

export function InstallPromptLoader() {
  return <InstallPrompt />;
}
