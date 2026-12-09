// Pelacakan migrasi (audit 2026-12 S-9 / P2-1).
// Mode default : periksa drift — file repo tanpa baris `schema_migrations`,
//                 baris hantu (tanpa file), dan hash yang tidak cocok.
// Mode --backfill : sisipkan file repo yang belum terlacak ke
//                 `public.schema_migrations` (provenance dicatat eksplisit).
// Keluar: 0 = bersih, 1 = drift terdeteksi (mode periksa).
//
// Pemakaian:
//   npm run audit:migrations            # periksa drift
//   node scripts/supabase/migration-drift.mjs --backfill
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { acceptedHashes, canonicalHash } from "./migration-hash.mjs";

const PROJECT_REF = "flbiltsyobllkxydyufq";
const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../../supabase/migrations");
const BACKFILL = process.argv.includes("--backfill");

const envText = await readFile(new URL("../../.env.local", import.meta.url), "utf8").catch(
  () => ""
);
const tokenLine = envText
  .split(/\r?\n/)
  .find((line) => line.startsWith("SUPABASE_ACCESS_TOKEN="));
const token =
  (process.env.SUPABASE_ACCESS_TOKEN ?? "").trim() ||
  (tokenLine ? tokenLine.slice("SUPABASE_ACCESS_TOKEN=".length).trim().replace(/^["']|["']$/g, "") : "");
if (!token) {
  throw new Error("SUPABASE_ACCESS_TOKEN tidak ditemukan (env atau .env.local)");
}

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

// 1. File migrasi di repo.
//    Baris pelacakan di produksi di-backfill dari checkout Windows, sehingga
//    hash-nya kadang dari isi CRLF, kadang LF, kadang campuran. Line ending tidak
//    mengubah arti SQL, jadi ketiga bentuk diterima saat membandingkan; perubahan
//    isi sungguhan tetap terdeteksi karena tidak cocok dengan satu pun.
const allFiles = await readdir(MIGRATIONS_DIR);
const files = allFiles.filter((f) => f.endsWith(".sql")).sort();

const repo = [];
for (const name of files) {
  const content = await readFile(path.join(MIGRATIONS_DIR, name), "utf8");
  repo.push({
    name,
    hash: canonicalHash(content),
    accepted: acceptedHashes(content),
  });
}

// 2. Baris pelacakan di DB.
const rows = await query(`SELECT id, name, content_hash, applied_at, source FROM public.schema_migrations`);
const tracked = new Map(rows.map((r) => [r.id, r]));

// 3. Analisis.
const untracked = repo.filter((r) => !tracked.has(r.name));
const ghosts = rows.filter((r) => !repo.some((f) => f.name === r.id));
const mismatches = repo.filter((r) => {
  const t = tracked.get(r.name);
  return t && t.content_hash && !r.accepted.has(t.content_hash);
});

// Collision nomor versi (mis. dua-duanya 00072_*) — peringatan, bukan drift.
const byVersion = new Map();
for (const name of files) {
  const m = name.match(/^(\d+[a-z]?)_/);
  if (!m) continue;
  const v = m[1];
  if (!byVersion.has(v)) byVersion.set(v, []);
  byVersion.get(v).push(name);
}
const collisions = [...byVersion.entries()].filter(([, names]) => names.length > 1);

console.log(`File migrasi repo : ${files.length}`);
console.log(`Baris terlacak    : ${rows.length}`);
console.log(`Belum terlacak    : ${untracked.length}`);
console.log(`Baris hantu       : ${ghosts.length}`);
console.log(`Hash tidak cocok  : ${mismatches.length}`);

for (const [v, names] of collisions) {
  console.log(`PERINGATAN collision ${v}: ${names.join(", ")}`);
}
for (const r of untracked) console.log(`  UNTRACKED: ${r.name}`);
for (const g of ghosts) console.log(`  HANTU    : ${g.id} (source=${g.source})`);
for (const m of mismatches) console.log(`  MISMATCH : ${m.name} (file berubah setelah diterapkan?)`);

// 4. Backfill.
if (BACKFILL) {
  if (untracked.length === 0) {
    console.log("\nBackfill: tidak ada yang perlu disisipkan.");
  } else {
    const values = untracked
      .map((r) => {
        // Provenance: file yang hari ini (2026-12-08) kita terapkan langsung.
        const appliedToday = ["00079", "00080", "00081"].some((p) => r.name.startsWith(p));
        const source = appliedToday ? "applied-2026-12-08" : "backfill-assumed-2026-12-08";
        const esc = (s) => s.replace(/'/g, "''");
        return `('${esc(r.name)}', '${esc(r.name)}', '${r.hash}', now(), '${source}')`;
      })
      .join(",\n");
    await query(
      `INSERT INTO public.schema_migrations (id, name, content_hash, applied_at, source) VALUES
${values}
ON CONFLICT (id) DO NOTHING`
    );
    console.log(`\nBackfill: ${untracked.length} baris disisipkan.`);
    console.log("Catatan: source 'backfill-assumed-2026-12-08' berarti dianggap sudah");
    console.log("diterapkan secara historis (diverifikasi audit 2026-12), bukan dibuktikan ulang.");
  }
} else {
  const drift = untracked.length + ghosts.length + mismatches.length;
  if (drift > 0) {
    console.log(`\nDRIFT TERDETEKSI (${drift}). Jalankan --backfill untuk melacak file baru.`);
    process.exitCode = 1;
  } else {
    console.log("\nBERSIH: tidak ada drift.");
  }
}
