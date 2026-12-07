// Backup tabel yang terpengaruh migrasi 00069 (MPR v4) sebelum diterapkan.
// Memakai Supabase Management API (bukan koneksi langsung / pg_dump).
// Snapshot JSON per tabel ke backups/phaseB-<timestamp>/.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PROJECT_REF = "flbiltsyobllkxydyufq";

// Tabel yang disentuh langsung atau tidak langsung oleh 00069:
//   - player_ratings   : constraint v3->v4, konversi data, default kolom
//   - rating_history   : constraint, konversi data, kolom baru
//   - player_profiles  : constraint self_assessed_level, sumber initial_rating
//   - users            : via handle_new_user / ensure_user_records
//   - public_players   : view dibuat ulang (MPR integer)
// Ditambah tabel terkait untuk konteks pemulihan.
const TABLES = [
  "player_ratings",
  "rating_history",
  "player_profiles",
  "users",
  "matches",
  "match_participants",
  "match_results",
];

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

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = path.join(process.cwd(), "backups", `phaseB-${stamp}`);
await mkdir(dir, { recursive: true });

const manifest = { generatedAt: new Date().toISOString(), tables: {} };

for (const table of TABLES) {
  const rows = await query(`SELECT * FROM public.${table}`);
  const count = Array.isArray(rows) ? rows.length : 0;
  await writeFile(path.join(dir, `${table}.json`), JSON.stringify(rows, null, 2), "utf8");
  manifest.tables[table] = { rows: count, file: `${table}.json` };
  console.log(`${table}: ${count} baris`);
}

// Snapshot juga definisi constraint + ACL fungsi rating, supaya pemulihan
// bisa membandingkan state sebelum/sesudah.
const schemaSnapshot = await query(`
  SELECT
    (SELECT jsonb_agg(jsonb_build_object('conname', conname, 'def', pg_get_constraintdef(oid)))
       FROM pg_constraint WHERE conrelid = 'public.player_ratings'::regclass) AS player_ratings_constraints,
    (SELECT jsonb_agg(jsonb_build_object('conname', conname, 'def', pg_get_constraintdef(oid)))
       FROM pg_constraint WHERE conrelid = 'public.rating_history'::regclass) AS rating_history_constraints,
    (SELECT jsonb_agg(jsonb_build_object('proname', proname, 'acl', proacl::text))
       FROM pg_proc WHERE pronamespace = 'public'::regnamespace
         AND proname IN ('mpr_set_player_rating','apply_match_rating_change',
                         'apply_match_rating_changes','award_match_exp',
                         'mpr_recalculate_player_history','mpr_recalculate_all_players'))
      AS rating_function_acl
`);
await writeFile(path.join(dir, "schema-snapshot.json"), JSON.stringify(schemaSnapshot, null, 2), "utf8");

await writeFile(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8");

await writeFile(
  path.join(dir, "README.txt"),
  [
    "Backup Phase B (sebelum migrasi 00069 MPR v4 diterapkan).",
    `Dibuat: ${new Date().toISOString()}`,
    "Isi: snapshot JSON per tabel + definisi constraint + ACL fungsi rating.",
    "Metode: Supabase Management API (bukan pg_dump / koneksi langsung).",
    "Pemulihan: INSERT ... ON CONFLICT manual, atau pulihkan nilai current_rating",
    "dari player_ratings.json dan rating_history.json.",
    "schema-snapshot.json memuat constraint & ACL sebelum perubahan untuk perbandingan.",
  ].join("\n"),
  "utf8"
);

console.log(`\nBackup tersimpan di ${dir}`);
console.log(`Manifest: ${manifest.tables ? Object.keys(manifest.tables).length : 0} tabel`);
