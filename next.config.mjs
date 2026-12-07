/** @type {import('next').NextConfig}
 */
const nextConfig = {
  reactStrictMode: true,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
      // OAuth provider avatars (Google, Facebook) are stored as remote URLs.
      { protocol: "https", hostname: "*.googleusercontent.com" },
      { protocol: "https", hostname: "platform-lookaside.fbsbx.com" },
      { protocol: "https", hostname: "*.fbcdn.net" },
    ],
  },
  async redirects() {
    return [
      { source: "/auth/login", destination: "/login", permanent: false },
      { source: "/auth/register", destination: "/register", permanent: false },
      { source: "/auth/forgot-password", destination: "/forgot-password", permanent: false },
      { source: "/auth/reset-password", destination: "/reset-password", permanent: false },
      // Menu "Cari Pemain" dipindahkan ke /leaderboard. URL lama (bila ada)
      // diarahkan ke sana supaya tidak menjadi 404.
      { source: "/cari-pemain", destination: "/leaderboard", permanent: false },
      // Route pendaftaran turnamen yang kanonik adalah /tournament/daftar
      // (tunggal). URL jamak /tournaments/daftar yang pernah diuji audit
      // 2026-12 (P1-10) diarahkan ke sana supaya tidak menjadi 404.
      { source: "/tournaments/daftar", destination: "/tournament/daftar", permanent: false },
    ];
  },
  async headers() {
    const securityHeaders = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(self), microphone=(), geolocation=(self)",
      },
    ];

    if (process.env.NODE_ENV === "production") {
      securityHeaders.push({
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains; preload",
      });
    }

    // Content-Security-Policy (audit 2026-12 S-5). Baseline sengaja permisif
    // secukupnya supaya tidak merusak aplikasi yang sudah ada:
    // - script 'unsafe-inline': Next.js App Router menyisipkan script inline;
    //   nonce belum dikonfigurasi, jadi inline diizinkan (upgrade path: nonce).
    // - connect-src: Supabase REST/Auth + Realtime (wss) — chat realtime
    //   memakai channel supabase-js.
    // - img-src https: data: blob:: avatar OAuth (googleusercontent/fbcdn),
    //   Supabase storage, dan object URL foto grup.
    // Di dev, React Refresh butuh 'unsafe-eval'.
    const scriptSrc =
      process.env.NODE_ENV === "production"
        ? "script-src 'self' 'unsafe-inline'"
        : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
    const csp = [
      "default-src 'self'",
      scriptSrc,
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join("; ");
    securityHeaders.push({ key: "Content-Security-Policy", value: csp });

    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;