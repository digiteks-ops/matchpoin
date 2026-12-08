// Generator migrasi rekonsiliasi policy RLS (audit 2026-12 S-8 / P2-2).
// Policy yang HIDUP di produksi tetapi TIDAK punya sumber di file migrasi repo
// dibuat ulang sebagai DDL mekanis (DROP POLICY IF EXISTS + CREATE POLICY)
// dengan definisi persis dari pg_get_expr — repo menjadi sumber kebenaran.
//
// Keluaran: supabase/migrations/00082_reconcile_live_policies.sql
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PROJECT_REF = "flbiltsyobllkxydyufq";
const OUT = path.resolve(import.meta.dirname, "../../supabase/migrations/00082_reconcile_live_policies.sql");

const env = await readFile(new URL("../../.env.local", import.meta.url), "utf8");
const tokenLine = env
  .split(/\r?\n/)
  .find((line) => line.startsWith("SUPABASE_ACCESS_TOKEN="));
if (!tokenLine) throw new Error("SUPABASE_ACCESS_TOKEN tidak ditemukan di .env.local");
const token = tokenLine
  .slice("SUPABASE_ACCESS_TOKEN=".length)
  .trim()
  .replace(/^["']|["']$/g, "");

async function query(sql) {
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query: sql }),
    }
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`Query gagal (${response.status}): ${JSON.stringify(body).slice(0, 300)}`);
  }
  return body;
}

// 1. Policy hidup + definisi + role.
const live = await query(`
  SELECT
    (SELECT n.nspname||'.'||c.relname FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.oid=polrelid) AS tbl,
    polname,
    polpermissive,
    polcmd,
    pg_get_expr(polqual, polrelid) AS qual,
    pg_get_expr(polwithcheck, polrelid) AS with_check,
    (SELECT array_agg(r.rolname ORDER BY r.rolname)
       FROM unnest(polroles) AS roloid JOIN pg_authid r ON r.oid=roloid) AS roles
  FROM pg_policy
  WHERE polrelid::regclass::text NOT LIKE 'storage%'
  ORDER BY polrelid::regclass::text, polname`);

// 2. Policy yang sudah terlacak di repo (pakai policy-audit parser sederhana:
//    cukup cek keberadaan nama di file migrasi — name-based, karena nama policy
//    unik per tabel dan repo tidak menduplikasi lintas skema secara sengaja).
const { readdir } = await import("node:fs/promises");
const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../../supabase/migrations");
const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql"));
const repoTexts = [];
for (const f of files) {
  repoTexts.push(await readFile(path.join(MIGRATIONS_DIR, f), "utf8"));
}
const repoBlob = repoTexts.join("\n");

function inRepo(name) {
  // Nama policy muncul sebagai literal dalam CREATE/DROP POLICY.
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:CREATE|DROP)\\s+(?:OR\\s+REPLACE\\s+)?POLICY\\s+(?:IF\\s+EXISTS\\s+)?(?:"${esc}"|\\b${esc}\\b)`, "i").test(repoBlob);
}

const missing = live.filter((p) => !inRepo(p.polname));
console.log(`Policy hidup: ${live.length}; tanpa sumber repo: ${missing.length}`);

// 3. Hasilkan DDL.
const cmdMap = { r: "SELECT", a: "INSERT", w: "UPDATE", d: "DELETE", "*": "ALL" };
const lines = [
  "-- ============================================================================\n-- 00082 — Rekonsiliasi policy RLS yang hanya hidup di produksi (S-8 / P2-2).\n-- ============================================================================\n-- Audit 2026-12 menemukan 68 policy RLS yang ADA di produksi tetapi TIDAK\n-- punya sumber di file migrasi repo (dibuat langsung di luar disiplin migrasi).\n-- Migrasi ini membuat ulang policy-policy tersebut dengan definisi PERSIS dari\n-- pg_get_expr (DDL mekanis, bukan ketikan ulang), sehingga repo menjadi sumber\n-- kebenaran dan proyek baru/staging bisa mereplikasi state produksi.\n--\n-- Semantik tidak berubah: setiap policy di-DROP lalu di-CREATE dengan definisi\n-- identik dalam satu transaksi. Policy yang sudah terlacak di repo TIDAK\n-- disertakan di sini.\n-- ============================================================================\n",
];

for (const p of missing) {
  const tbl = p.tbl; // sudah schema-qualified (public.x)
  const name = p.polname;
  const perm = p.polpermissive ? "PERMISSIVE" : "RESTRICTIVE";
  const cmd = cmdMap[p.polcmd] ?? "ALL";
  const roles = p.roles && p.roles.length > 0 ? p.roles.join(", ") : "PUBLIC";
  lines.push(`-- ${tbl}.${name}`);
  lines.push(`DROP POLICY IF EXISTS "${name.replace(/"/g, '""')}" ON ${tbl};`);
  let create = `CREATE POLICY "${name.replace(/"/g, '""')}" ON ${tbl}\n  AS ${perm}\n  FOR ${cmd}\n  TO ${roles}`;
  if (p.qual) create += `\n  USING (${p.qual})`;
  if (p.with_check) create += `\n  WITH CHECK (${p.with_check})`;
  lines.push(create + ";");
  lines.push("");
}

await writeFile(OUT, lines.join("\n"), "utf8");
console.log(`Ditulis: ${OUT} (${missing.length} policy)`);
