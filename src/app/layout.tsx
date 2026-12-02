import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Barlow_Condensed } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { MobileTabBar } from "@/components/layout/mobile-tab-bar";
import { WhatsappFloat } from "@/components/layout/whatsapp-float";
import { FloatingChatLoader } from "@/components/chat/floating-chat-loader";
import { InstallPromptLoader } from "@/components/pwa/install-prompt-loader";
import { AppSplash } from "@/components/pwa/app-splash";
import { INSTALL_BOOTSTRAP_SCRIPT } from "@/lib/pwa/install-prompt-core.mjs";
import { SITE_NAME, SITE_URL } from "@/lib/site-config";

// Variable font: satu berkas untuk seluruh rentang berat (400–800), bukan lima
// berkas statis. Ini memangkas unduhan font di dev (compile) maupun produksi.
const fontSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

// Condensed numerals for scoreboard figures (MPR, scores, dates, slots).
const fontDisplay = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-display",
  display: "swap",
});

const SITE_TITLE = "MATCHPOIN — Track Your Rating and Improve";
const SITE_DESCRIPTION =
  "Pantau rating, temukan lawan tanding tenis seimbang, jadwalkan pertandingan, dan pantau MPR – MatchPoin Rating (0–4.999) di Makassar.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
  keywords: [
    "tennis",
    "makassar",
    "matchmaking tenis",
    "tenis makassar",
    "track your rating",
    "improve tennis rating",
    "MPR rating tenis",
    "player rating",
    "komunitas tenis indonesia",
  ],
  openGraph: {
    type: "website",
    locale: "id_ID",
    url: SITE_URL,
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
  },
  // PWA: manifest membuat Chrome/Edge/Samsung Internet di Android menawarkan
  // "Add to Home Screen" (dan memasang sebagai aplikasi). iOS memakai
  // apple-touch-icon + apple-mobile-web-app-* di bawah.
  manifest: "/manifest.webmanifest",
  applicationName: SITE_NAME,
  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
    shortcut: ["/icons/icon-192.png"],
  },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0B1F44",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={`${fontSans.variable} ${fontDisplay.variable}`}>
      <body className="font-sans min-h-screen flex flex-col bg-court text-ink antialiased selection:bg-ball selection:text-ink">
        {/*
          Ditulis inline dan sedini mungkin: `beforeinstallprompt` hanya dipicu
          sekali oleh browser dan bisa datang sebelum komponen tombol selesai
          diunduh, jadi event-nya ditahan dulu lalu disimpan untuk tombol.
          Skrip ini juga mendaftarkan service worker yang disyaratkan
          Chrome/Edge Android untuk menawarkan pemasangan; di `next dev`
          pendaftaran itu gagal sendiri karena http non-localhost tidak
          mengizinkannya.
        */}
        <script
          id="pwa-install-bootstrap"
          dangerouslySetInnerHTML={{ __html: INSTALL_BOOTSTRAP_SCRIPT }}
        />
        <AppSplash />
        <Navbar />
        <main className="app-main flex-1 flex flex-col">{children}</main>
        <Footer />
        <WhatsappFloat />
        <FloatingChatLoader />
        <InstallPromptLoader />
        <MobileTabBar />
      </body>
    </html>
  );
}
