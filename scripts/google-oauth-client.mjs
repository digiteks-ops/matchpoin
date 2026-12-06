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
import { existsSync, readFileSync } from "node:fs";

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
const run = command === "set" ? set(args) : show();
run.catch((error) => {
  console.error(error.message);
  process.exit(1);
});
