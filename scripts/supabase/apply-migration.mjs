// Menjalankan file migrasi SQL ke database live lewat Supabase Management API.
// Pemakaian: node scripts/supabase/apply-migration.mjs supabase/migrations/00067_....sql
import { readFile } from "node:fs/promises";

const PROJECT_REF = "flbiltsyobllkxydyufq";

const target = process.argv[2];
if (!target) throw new Error("Path file migrasi wajib diisi.");

const env = await readFile(new URL("../../.env.local", import.meta.url), "utf8");
const tokenLine = env.split(/\r?\n/).find((line) => line.startsWith("SUPABASE_ACCESS_TOKEN="));
if (!tokenLine) throw new Error("SUPABASE_ACCESS_TOKEN tidak ditemukan di .env.local");
const token = tokenLine.slice("SUPABASE_ACCESS_TOKEN=".length).trim().replace(/^["']|["']$/g, "");

const sql = await readFile(new URL(`../../${target}`, import.meta.url), "utf8");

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
  console.error(`Migrasi gagal (${response.status}):`, JSON.stringify(body, null, 2));
  process.exit(1);
}

console.log(`Migrasi ${target} diterapkan.`);
console.log(JSON.stringify(body).slice(0, 500));
