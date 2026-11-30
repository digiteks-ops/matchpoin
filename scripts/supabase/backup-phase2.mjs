// Backup tabel yang terpengaruh Phase 2 sebelum migrasi 00066/00067 dijalankan.
// Menulis snapshot JSON ke backups/phase2-<timestamp>/ memakai Supabase
// Management API (bukan koneksi langsung), sama seperti backup Phase 1.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PROJECT_REF = "flbiltsyobllkxydyufq";
const TABLES = [
  "matches",
  "match_participants",
  "match_invitations",
  "match_results",
  "communities",
  "community_hosts",
  "community_members",
  "user_roles",
  "player_ratings",
];

const env = await readFile(new URL("../../.env.local", import.meta.url), "utf8");
const tokenLine = env.split(/\r?\n/).find((line) => line.startsWith("SUPABASE_ACCESS_TOKEN="));
if (!tokenLine) throw new Error("SUPABASE_ACCESS_TOKEN tidak ditemukan di .env.local");
const token = tokenLine.slice("SUPABASE_ACCESS_TOKEN=".length).trim().replace(/^["']|["']$/g, "");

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
    throw new Error(`Query gagal (${response.status}): ${JSON.stringify(body)}`);
  }
  return body;
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = path.join(process.cwd(), "backups", `phase2-${stamp}`);
await mkdir(dir, { recursive: true });

for (const table of TABLES) {
  const rows = await query(`SELECT * FROM public.${table}`);
  await writeFile(path.join(dir, `${table}.json`), JSON.stringify(rows, null, 2), "utf8");
  console.log(`${table}: ${Array.isArray(rows) ? rows.length : 0} baris`);
}

await writeFile(
  path.join(dir, "README.txt"),
  [
    "Backup Phase 2 (sebelum migrasi 00066 & 00067).",
    `Dibuat: ${new Date().toISOString()}`,
    "Isi: snapshot JSON per tabel lewat Supabase Management API.",
    "Pulihkan manual dengan INSERT ... ON CONFLICT bila migrasi perlu dibatalkan.",
  ].join("\n"),
  "utf8"
);

console.log(`Backup tersimpan di ${dir}`);
