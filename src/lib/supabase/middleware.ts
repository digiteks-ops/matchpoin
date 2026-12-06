import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { Database } from "@/types/database.types";
import {
  isAuthPath,
  isProtectedAppPath,
  isSupabaseAuthCookieName,
  loginPathFor,
} from "@/lib/auth/protected-routes.mjs";
import { PASSWORD_RECOVERY_PATH } from "@/lib/auth/callback-url.mjs";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseAnonKey) {
    return response;
  }

  // Tamu tidak punya cookie sesi Supabase, jadi `auth.getUser()` hanya akan
  // menghabiskan satu panggilan jaringan tanpa mengubah hasil. Periksa cookie
  // lebih dulu: tanpa cookie, pengunjung pasti tamu.
  const hasSessionCookie = request.cookies
    .getAll()
    .some((cookie) => isSupabaseAuthCookieName(cookie.name));

  if (!hasSessionCookie) {
    const pathname = request.nextUrl.pathname;
    if (isProtectedAppPath(pathname)) {
      const url = request.nextUrl.clone();
      // Bawa query asli (mis. ?pairs=1 pada tautan pasangan tetap atau filter
      // daftar) agar tujuan setelah login tidak kehilangan konteks.
      const redirectTarget = `${pathname}${request.nextUrl.search}`;
      url.pathname = loginPathFor(pathname);
      url.search = "";
      url.searchParams.set("redirectTo", redirectTarget);
      return NextResponse.redirect(url);
    }
    return response;
  }

  const supabase = createServerClient<Database>(supabaseUrl, supabaseAnonKey, {
    cookies: {
      get(name: string) {
        return request.cookies.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        request.cookies.set({
          name,
          value,
          ...options,
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({
          name,
          value,
          ...options,
        });
      },
      remove(name: string, options: CookieOptions) {
        request.cookies.set({
          name,
          value: "",
          ...options,
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({
          name,
          value: "",
          ...options,
        });
      },
    },
  });

  // Check auth user session
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;

  // /reset-password harus tetap bisa dibuka walau sesi pemulihan sudah aktif —
  // justru sesi itulah yang membuat ganti kata sandi bisa disimpan. Sebelumnya
  // halaman ini ikut dipantulkan ke /dashboard sehingga formulir ganti sandi
  // tidak pernah muncul setelah pemain mengklik tautan dari email.
  if (user && isAuthPath(pathname) && pathname !== PASSWORD_RECOVERY_PATH) {
    const url = request.nextUrl.clone();
    url.pathname = "/player";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // If user is guest and trying to visit protected routes, redirect to login with return URL
  if (!user && isProtectedAppPath(pathname)) {
    const url = request.nextUrl.clone();
    // Pertahankan query agar konteks halaman (mis. ?pairs=1) tidak hilang.
    const redirectTarget = `${pathname}${request.nextUrl.search}`;
    url.pathname = loginPathFor(pathname);
    url.search = "";
    url.searchParams.set("redirectTo", redirectTarget);
    return NextResponse.redirect(url);
  }

  return response;
}
