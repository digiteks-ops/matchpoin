import { type NextRequest, NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { isAuthPath, isProtectedAppPath } from "@/lib/auth/protected-routes.mjs";

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;

  // Public auth routes and logout are handled by their route handlers.
  // /auth/verify adalah halaman klien yang menukar token verifikasi email;
  // jangan pernah dipantulkan oleh pemeriksaan sesi.
  if (
    pathname.startsWith("/auth") ||
    pathname.startsWith("/api/auth") ||
    pathname === "/"
  ) {
    return NextResponse.next();
  }

  // Hanya rute yang perilakunya bergantung pada sesi yang perlu memverifikasi
  // sesi Supabase (satu putaran jaringan ke Auth). Halaman publik (/players,
  // /leaderboard, /matches, ...) dan route handler API membaca sesi sendiri,
  // jadi pemeriksaan ulang di middleware hanya menambah latensi navigasi.
  if (!isProtectedAppPath(pathname) && !isAuthPath(pathname)) {
    return NextResponse.next();
  }

  return await updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public assets
     */
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
