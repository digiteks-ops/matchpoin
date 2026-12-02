"use client";

import React from "react";
import { MessageCircle } from "lucide-react";
import {
  ADMIN_WHATSAPP_NUMBER,
  adminWhatsappUrl,
} from "@/lib/notifications/whatsapp-core.mjs";

const DEFAULT_MESSAGE = "Halo Admin MATCHPOIN, saya ingin bertanya.";

/**
 * Tombol mengambang "Chat Admin" di kanan bawah setiap halaman.
 *
 * Memakai tautan `wa.me` biasa, bukan Widget API: tidak butuh script pihak
 * ketiga, tetap jalan walau WhatsApp Web belum login, dan aman untuk perangkat
 * yang tidak memasang aplikasi WhatsApp.
 *
 * Secondary control: sits above the primary navy chat FAB on every breakpoint.
 */
export function WhatsappFloat() {
  const href = adminWhatsappUrl(DEFAULT_MESSAGE);

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat Admin lewat WhatsApp"
      title={`Chat Admin WhatsApp (+${ADMIN_WHATSAPP_NUMBER})`}
      className="fab-wa fixed right-4 z-40 flex h-11 w-11 items-center justify-center rounded-full bg-[#0E7C4A] text-white ring-1 ring-white/40 transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 md:right-6 md:h-14 md:w-14"
    >
      <MessageCircle className="h-5 w-5 md:h-6 md:w-6" />
    </a>
  );
}
