/**
 * MATCHPOIN — kelola Google OAuth client di Supabase lewat Management API.
 *
 * Dipakai saat OAuth client Google harus diganti (mis. project Google Cloud
 * dipindah ke akun lain). Mengubah client ID + secret di Supabase tidak
 * memutus akun pengguna yang sudah ada: identitas user terikat ke email
 * Google-nya, bukan ke client ID.
 *
 * Usage:
 *   node scripts/google-oauth-client.mjs show
 *   node scripts/google-oauth-client.mjs set <CLIENT_ID> <CLIENT_SECRET>
 *
 * Env (dibaca dari .env / .env.local):
 *   NEXT_PUBLIC_SUPABASE_URL      — untuk menurunkan project ref
 *   SUPABASE_ACCESS_TOKEN         — personal access token (sbp_...)
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

function loadEnv(file) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!match) continue;
    if (!process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
}
for (const file of [".env", ".env.local"]) loadEnv(file);

const env = (name) => (process.env[name] ?? "").trim();

const projectUrl = env("NEXT_PUBLIC_SUPABASE_URL");
const token = env("SUPABASE_ACCESS_TOKEN");
const ref = projectUrl.replace(/^https?:\/\//, "").split(".")[0];

if (!ref || !token) {
  console.error("Butuh NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_ACCESS_TOKEN di .env/.env.local.");
  process.exit(1);
}

const endpoint = `https://api.supabase.com/v1/projects/${ref}/config/auth`;
const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

function mask(value) {
  if (!value) return "(kosong)";
  return value.length <= 12 ? "***" : `${value.slice(0, 10)}…${value.slice(-4)}`;
}

async function show() {
  const res = await fetch(endpoint, { headers });
  if (!res.ok) throw new Error(`GET ${res.status}: ${await res.text()}`);
  const cfg = await res.json();
  console.log(`project ref          : ${ref}`);
  console.log(`google enabled       : ${cfg.external_google_enabled}`);
  console.log(`google client id     : ${cfg.external_google_client_id ?? "(kosong)"}`);
  console.log(`google client secret : ${mask(cfg.external_google_secret)}`);
  console.log(`site_url             : ${cfg.site_url}`);
  console.log(`redirect allow-list  : ${cfg.uri_allow_list}`);
  console.log("");
  console.log("Redirect URI yang WAJIB terdaftar di Google Cloud Console:");
  console.log(`  https://${ref}.supabase.co/auth/v1/callback`);
}

async function set([clientId, clientSecret]) {
  if (!clientId || !clientSecret) {
    console.error("Usage: node scripts/google-oauth-client.mjs set <CLIENT_ID> <CLIENT_SECRET>");
    process.exit(1);
  }
  if (!clientId.endsWith(".apps.googleusercontent.com")) {
    console.error(`Client ID tidak valid: harus berakhiran .apps.googleusercontent.com`);
    process.exit(1);
  }
  const res = await fetch(endpoint, {
    method: "PATCH",
    headers,
    body: JSON.stringify({
      external_google_enabled: true,
      external_google_client_id: clientId,
      external_google_secret: clientSecret,
    }),
  });
  if (!res.ok) throw new Error(`PATCH ${res.status}: ${await res.text()}`);
  console.log(`OK — Google OAuth client di Supabase (${ref}) sudah diganti.`);
  await show();
}

const [command, ...args] = process.argv.slice(2);

/**
 * `check` — memastikan Supabase benar-benar mengirim client_id tertentu ke
 * Google. Berguna saat branding sudah diisi tapi layar login tidak berubah:
 * sering kali OAuth client yang dipakai Supabase ternyata milik project
 * Google Cloud yang lain.
 */
async function check([expected]) {
  const anonKey = env("NEXT_PUBLIC_SUPABASE_ANON_KEY");
  if (!anonKey) {
    console.error("Butuh NEXT_PUBLIC_SUPABASE_ANON_KEY untuk memanggil endpoint authorize.");
    process.exit(1);
  }
  const siteUrl = env("NEXT_PUBLIC_SITE_URL") || "https://matchpoin.web.id";
  const url =
    `${projectUrl.replace(/\/$/, "")}/auth/v1/authorize?provider=google&redirect_to=` +
    encodeURIComponent(`${siteUrl}/auth/callback`);

  const res = await fetch(url, { headers: { apikey: anonKey } });
  const html = await res.text();
  const ids = [...new Set([...html.matchAll(/client_id=([A-Za-z0-9._-]{20,})/g)].map((m) => m[1]))];

  console.log(`redirect ke Google : ${res.url.split("?")[0]}`);
  console.log(`client_id dipakai  : ${ids[0] ?? "(tidak terdeteksi)"}`);
  if (expected) {
    const ok = ids.includes(expected);
    console.log(`client_id diharap : ${expected}`);
    console.log(ok ? "MATCH — branding harusnya diisi di project ini." : "BEDA — branding diisi di project Google Cloud yang salah.");
  }
  const projectNumber = ids[0]?.split("-")[0];
  if (projectNumber) {
    console.log("");
    console.log(`Buka branding project INI (bukan yang lain):`);
    console.log(`  https://console.cloud.google.com/auth/branding?project=${projectNumber}`);
    console.log(`  https://console.cloud.google.com/auth/clients?project=${projectNumber}`);
  }
}

/**
 * `backup` — menyimpan client ID + secret yang sedang aktif ke
 * `backups/google-oauth-client-backup.json` (folder ini di-gitignore).
 * Jalankan SEBELUM `set` supaya bisa `restore` bila login jadi bermasalah.
 */
async function backup() {
  const res = await fetch(endpoint, { headers });
  if (!res.ok) throw new Error(`GET ${res.status}: ${await res.text()}`);
  const cfg = await res.json();
  const dir = "backups";
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  const file = `${dir}/google-oauth-client-backup.json`;
  const payload = {
    savedAt: new Date().toISOString(),
    projectRef: ref,
    external_google_enabled: cfg.external_google_enabled,
    external_google_client_id: cfg.external_google_client_id,
    external_google_secret: cfg.external_google_secret,
  };
  writeFileSync(file, JSON.stringify(payload, null, 2), "utf8");
  console.log(`Backup tersimpan: ${file}`);
  console.log(`  client id : ${payload.external_google_client_id}`);
  console.log(`  (folder backups/ di-gitignore — secret tidak ikut ter-commit)`);
}

/** `restore` — mengembalikan client ID + secret dari file backup. */
async function restore() {
  const file = "backups/google-oauth-client-backup.json";
  if (!existsSync(file)) throw new Error(`Backup tidak ada: ${file}`);
  const saved = JSON.parse(readFileSync(file, "utf8"));
  if (!saved.external_google_client_id || !saved.external_google_secret) {
    throw new Error("File backup tidak berisi client id/secret.");
  }
  console.log(`Mengembalikan client dari backup (${saved.savedAt})…`);
  await set([saved.external_google_client_id, saved.external_google_secret]);
}

/**
 * `preflight <clientId>` — memeriksa client ID SEBELUM ditukar ke Supabase.
 * Tanpa ini, client yang salah konfigurasi akan mematikan login Google
 * seluruh pengguna. Yang diperiksa: apakah Google mengenali client ID-nya,
 * dan apakah redirect URI Supabase sudah terdaftar di client itu.
 */
async function preflight([clientId]) {
  if (!clientId) {
    console.error("Usage: node scripts/google-oauth-client.mjs preflight <CLIENT_ID>");
    process.exit(1);
  }
  const redirectUri = `https://${ref}.supabase.co/auth/v1/callback`;
  const url =
    "https://accounts.google.com/o/oauth2/v2/auth?client_id=" +
    encodeURIComponent(clientId) +
    "&redirect_uri=" +
    encodeURIComponent(redirectUri) +
    "&response_type=code&scope=" +
    encodeURIComponent("openid email profile") +
    "&prompt=consent";

  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
  });
  const html = await res.text();

  const checks = [
    ["client tidak dikenal Google (invalid_client)", /invalid_client|Error 401/i],
    ["redirect URI belum terdaftar (redirect_uri_mismatch)", /redirect_uri_mismatch|Error 400/i],
    ["client dinonaktifkan (deleted_client)", /deleted_client|disabled_client/i],
  ];

  console.log(`client id     : ${clientId}`);
  console.log(`redirect uri  : ${redirectUri}`);
  console.log("");

  let failed = false;
  for (const [label, pattern] of checks) {
    if (pattern.test(html)) {
      console.log(`GAGAL — ${label}`);
      failed = true;
    }
  }

  if (!failed) {
    const reachedSignIn = /accounts\.google\.com\/v3\/signin|Sign in|Choose an account|Pilih akun/i.test(html);
    if (reachedSignIn) {
      console.log("LULUS — Google mengenali client ini dan menerima redirect URI.");
      console.log("Aman untuk ditukar: node scripts/google-oauth-client.mjs set <ID> <SECRET>");
    } else {
      console.log(`TIDAK PASTI — respons Google tidak dikenali (HTTP ${res.status}).`);
      console.log("Buka URL ini di browser dan lihat sendiri:");
      console.log(`  ${url}`);
      process.exitCode = 2;
    }
  } else {
    console.log("");
    console.log("JANGAN ditukar dulu. Perbaiki di Google Cloud Console -> Clients:");
    console.log(`  Authorized redirect URIs : ${redirectUri}`);
    process.exitCode = 1;
  }
}

const run =
  command === "set"
    ? set(args)
    : command === "check"
      ? check(args)
      : command === "preflight"
        ? preflight(args)
        : command === "backup"
          ? backup()
          : command === "restore"
            ? restore()
            : show();
run.catch((error) => {
  console.error(error.message);
  process.exit(1);
});
