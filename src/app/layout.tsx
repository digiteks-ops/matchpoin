import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import { Navbar } from "@/components/layout/navbar";
import { Footer } from "@/components/layout/footer";
import { WhatsappFloat } from "@/components/layout/whatsapp-float";
import { FloatingChatLoader } from "@/components/chat/floating-chat-loader";
import { SITE_NAME, SITE_URL } from "@/lib/site-config";

// Variable font: satu berkas untuk seluruh rentang berat (400–800), bukan lima
// berkas statis. Ini memangkas unduhan font di dev (compile) maupun produksi.
const fontSans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const SITE_TITLE = "MATCHPOIN — Track Your Rating and Improve";
const SITE_DESCRIPTION =
  "Pantau rating, temukan lawan tanding tenis seimbang, jadwalkan pertandingan, dan pantau MPR – MatchPoin Rating (1.000–16.500) di Makassar.";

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
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" className={fontSans.variable}>
      <body className="font-sans min-h-screen flex flex-col bg-[#F4F5F7] text-slate-900 antialiased selection:bg-matchpoin-tennis selection:text-matchpoin-navy">
        <Navbar />
        <main className="flex-1 flex flex-col">{children}</main>
        <Footer />
        <WhatsappFloat />
        <FloatingChatLoader />
      </body>
    </html>
  );
}
