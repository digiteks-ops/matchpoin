// Backup menyeluruh SEBELUM hard-delete T3/T4 + P3-1 (audit 2026-12 Fase H).
// Snapshot JSON semua tabel yang punya FK ke users/matches (+ auth.users
// subset) via Supabase Management API. Restore point: backups/harddelete-<stamp>/.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PROJECT_REF = "flbiltsyobllkxydyufq";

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
    throw new Error(`Query gagal (${response.status}): ${JSON.stringify(body)}`);
  }
  return body;
}

// Daftar tabel: semua yang punya FK ke public.users atau public.matches,
// ditambah tabel child matches yang tidak terdeteksi + tabel ringkasan.
const tableRows = await query(`
  SELECT DISTINCT n.nspname || '.' || c.relname AS tbl
  FROM pg_constraint con
  JOIN pg_class c ON c.oid = con.conrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE con.contype='f' AND con.confrelid IN ('public.users'::regclass, 'public.matches'::regclass)
  ORDER BY 1`);
const tables = tableRows.map((r) => r.tbl).filter((t) => t.startsWith("public."));
// Tambahan eksplisit (child matches yang FK-nya mungkin tidak terdeteksi di atas
// karena conrelid di-skema lain, dan tabel agregat).
for (const extra of [
  "public.league_pairings",
  "public.match_cancellation_requests",
  "public.match_wo_reports",
  "public.leaderboards",
  "public.public_players",
]) {
  if (!tables.includes(extra)) tables.push(extra);
}

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = path.join(process.cwd(), "backups", `harddelete-${stamp}`);
await mkdir(dir, { recursive: true });

const manifest = {
  generatedAt: new Date().toISOString(),
  purpose: "Restore point sebelum hard-delete 47 akun dummy + 4 akun @makassar.id (T3/T4 + P3-1)",
  method: "Supabase Management API (bukan pg_dump)",
  tables: {},
  skipped: [],
};

for (const tbl of tables) {
  try {
    const rows = await query(`SELECT * FROM ${tbl}`);
    const name = tbl.split(".").pop();
    const count = Array.isArray(rows) ? rows.length : 0;
    await writeFile(path.join(dir, `${name}.json`), JSON.stringify(rows, null, 2), "utf8");
    manifest.tables[tbl] = { rows: count, file: `${name}.json` };
    console.log(`${tbl}: ${count} baris`);
  } catch (e) {
    // Tabel/kolum tertentu (mis. view dengan kolom sensitif) mungkin gagal;
    // catat dan lanjutkan.
    manifest.skipped.push({ table: tbl, error: e.message.slice(0, 200) });
    console.log(`${tbl}: LEWAT — ${e.message.slice(0, 120)}`);
  }
}

// auth.users subset (51 target) — untuk pemulihan akun login bila diperlukan.
const targetIds = `(SELECT id FROM public.users WHERE is_dummy=true OR email LIKE '%@makassar.id')`;
try {
  const authRows = await query(
    `SELECT id, email, phone, created_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data,
            role, is_sso_user, deleted_at
     FROM auth.users WHERE id IN ${targetIds}`
  );
  await writeFile(path.join(dir, "auth-users-targets.json"), JSON.stringify(authRows, null, 2), "utf8");
  manifest.tables["auth.users (targets)"] = { rows: Array.isArray(authRows) ? authRows.length : 0, file: "auth-users-targets.json" };
  console.log(`auth.users (targets): ${Array.isArray(authRows) ? authRows.length : 0} baris`);
} catch (e) {
  manifest.skipped.push({ table: "auth.users", error: e.message.slice(0, 200) });
  console.log(`auth.users: LEWAT — ${e.message.slice(0, 120)}`);
}

await writeFile(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");
await writeFile(
  path.join(dir, "README.txt"),
  [
    "Backup Fase H — restore point sebelum hard-delete data tes (T3/T4 + P3-1).",
    `Dibuat: ${new Date().toISOString()}`,
    "Cakupan: semua tabel dengan FK ke users/matches + auth.users (subset target).",
    "Target penghapusan: 47 akun is_dummy + 4 akun @makassar.id; 161 match",
    "(seed=dummy ATAU organizer dummy); 3 baris tournament_registration_audit_logs.",
    "Pemulihan: INSERT manual dari file JSON per tabel (urutan: users dulu, lalu child),",
    "atau pulihkan auth.users dari auth-users-targets.json untuk akun login.",
    "Catatan: rating_history TIDAK punya FK ke matches — baris riwayat untuk match",
    "yang dihapus tetap bertahan (diverifikasi: 0 baris pengguna nyata terdampak).",
  ].join("\n"),
  "utf8"
);

console.log(`\nSelesai. Direktori: ${dir}`);
console.log(`Tabel dibackup: ${Object.keys(manifest.tables).length}, dilewati: ${manifest.skipped.length}`);
