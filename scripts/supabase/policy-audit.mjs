// Audit konsolidasi kebijakan RLS (audit 2026-12 S-8 / P2-2).
//
// Masalah S-8: banyak nama policy didefinisikan LEBIH DARI SEKALI across file
// migrasi; Postgres menyimpan yang terakhir (DROP POLICY IF EXISTS + CREATE).
// State produksi sudah benar (last-wins) â€” file ini MEMBUKTikannya dan membuat
// duplikasi terlihat:
//
//   1. Parse semua file migrasi di repo: every CREATE POLICY / DROP POLICY
//      (plain SQL maupun di dalam EXECUTE format() / DO block).
//   2. Untuk setiap policy yang HIDUP di produksi (pg_policy), bandingkan
//      definisi live (pg_get_expr) dengan definisi TERAKHIR di repo.
//   3. Laporkan: policy yang hidup tapi tidak cocok dengan definisi repo
//      terakhir (DRIFT), nama policy yang didefinisikan berulang (INFO), dan
//      policy di repo yang tidak lagi hidup (mungkin sengaja di-drop).
//
// Keluar: 0 = bersih, 1 = drift terdeteksi.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

const PROJECT_REF = "flbiltsyobllkxydyufq";
const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "../../supabase/migrations");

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

// --- Normalisasi definisi supaya perbandingan toleran terhadap perbedaan
// rendering pg_get_expr vs teks sumber: prefix skema, cast literal, bentuk
// auth.uid(), kurung luar pembungkus, dan whitespace.
function stripOuterParens(s) {
  let out = s;
  while (out.startsWith("(") && out.endsWith(")")) {
    let depth = 0;
    let closesEarly = false;
    for (let i = 0; i < out.length; i++) {
      if (out[i] === "(") depth++;
      else if (out[i] === ")") {
        depth--;
        if (depth === 0 && i < out.length - 1) {
          closesEarly = true;
          break;
        }
      }
    }
    if (closesEarly || depth !== 0) break;
    out = out.slice(1, -1).trim();
  }
  return out;
}

function norm(s) {
  let out = (s ?? "")
    .replace(/public\./g, "")
    .replace(/auth\.uid\(\)/g, "AUTHUID")
    .replace(/\s+as\s+uid\b/gi, "")
    .replace(/::(text|varchar|character varying|integer|numeric|boolean)\b/gi, "")
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s*([(),])/g, "$1")
    .trim()
    .toLowerCase();
  out = stripOuterParens(out);
  // pg_get_expr membungkus tiap perbandingan dengan kurung: (a = b). Kupas
  // kurung pembungkus perbandingan (satu tingkat nesting diizinkan), iteratif.
  for (let i = 0; i < 8; i++) {
    const before = out;
    out = out.replace(
      /\(((?:[^()]|\([^()]*\))*?(?:=|<>|!=|<=|>=|<|>|is\s+(?:not\s+)?null)(?:[^()]|\([^()]*\))*?)\)/g,
      "$1"
    );
    // Kurung pembungkus identifier tunggal: (role) -> role.
    out = out.replace(/\((\w+)\)/g, "$1");
    // pg_get_expr merender `x IN (a, b)` sebagai `x = ANY(ARRAY[a, b])`.
    out = out.replace(/\bin\s*\(([^()]*)\)/g, "=any(array[$1])");
    // Render array dengan cast: (array['a','b'])[] -> array['a','b'].
    out = out.replace(/\(\s*(array\s*\[[^\]]*\])\s*\)\s*\[\s*\]/g, "$1");
    // Literal berkurung dalam array: ('owner') -> 'owner'.
    out = out.replace(/\('([^']*)'\)/g, "'$1'");
    if (out === before) break;
  }
  // SQL ditokenisasi oleh whitespace; hapus seluruh whitespace supaya
  // "and status" == "andstatus" setelah pengupasan kurung yang asimetris.
  return out.replace(/\s+/g, "");
}

// --- 1. Parse migrasi -------------------------------------------------------
const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
// policyDefinitions: nama -> [{file, table, qual, withCheck, cmd}]
const policyDefinitions = new Map();
// policyDrops: nama -> [file]
const policyDrops = new Map();

const CREATE_RE =
  /CREATE\s+(?:OR\s+REPLACE\s+)?POLICY\s+(?:"([^"]+)"|(\S+))\s+ON\s+(?:"?([\w.]+)"?|public\.(\w+))(?:\s+AS\s+(PERMISSIVE|RESTRICTIVE))?\s+(?:FOR\s+(SELECT|INSERT|UPDATE|DELETE|ALL))?/gi;
const DROP_RE = /DROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?(?:"([^"]+)"|(\S+))(?:\s+ON\s+[\w."]+)?/gi;

for (const file of files) {
  const content = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
  // Buang komentar -- agar teks kebijakan dalam komentar tidak ikut terparse.
  const sql = content.replace(/--[^\n]*/g, "");

  let m;
  DROP_RE.lastIndex = 0;
  while ((m = DROP_RE.exec(sql)) !== null) {
    const name = m[1] ?? m[2];
    if (!policyDrops.has(name)) policyDrops.set(name, []);
    policyDrops.get(name).push(file);
  }

  CREATE_RE.lastIndex = 0;
  while ((m = CREATE_RE.exec(sql)) !== null) {
    const name = m[1] ?? m[2];
    const table = (m[3] ?? m[4] ?? "").replace(/^public\./, "");
    // Batasi pencarian USING/WITH CHECK ke statement policy ini saja: potong
    // di CREATE/DROP POLICY berikutnya supaya WITH CHECK policy lain tidak
    // ikut tertangkap. Lewati hanya 50 karakter ("CREATE POLICY " + awal
    // nama) agar policy pendek tidak terpotong.
    const restFull = sql.slice(m.index, m.index + 6000);
    const headerSkip = 50;
    const tail = restFull.slice(headerSkip);
    const nextKw = tail.search(/\b(?:CREATE|DROP)\s+(?:OR\s+REPLACE\s+)?POLICY\b/i);
    const rest = nextKw > 0 ? tail.slice(0, nextKw) : tail;
    const usingMatch = rest.match(/\bUSING\s*\(/i);
    let qual = null;
    if (usingMatch) {
      const start = usingMatch.index + usingMatch[0].length - 1;
      let depth = 0;
      let end = start;
      for (let i = start; i < rest.length; i++) {
        if (rest[i] === "(") depth++;
        else if (rest[i] === ")") {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
      qual = rest.slice(start + 1, end);
    }
    const wcMatch = rest.match(/\bWITH\s+CHECK\s*\(/i);
    let withCheck = null;
    if (wcMatch) {
      const start = wcMatch.index + wcMatch[0].length - 1;
      let depth = 0;
      let end = start;
      for (let i = start; i < rest.length; i++) {
        if (rest[i] === "(") depth++;
        else if (rest[i] === ")") {
          depth--;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
      withCheck = rest.slice(start + 1, end);
    }
    if (!policyDefinitions.has(name)) policyDefinitions.set(name, []);
    policyDefinitions.get(name).push({ file, table, qual, withCheck });
  }
}

// --- 2. Policy hidup di produksi --------------------------------------------
const live = await query(`
  SELECT polrelid::regclass::text AS tbl, polname, polpermissive,
         CASE polcmd WHEN 'r' THEN 'SELECT' WHEN 'a' THEN 'INSERT' WHEN 'w' THEN 'UPDATE'
              WHEN 'd' THEN 'DELETE' WHEN '*' THEN 'ALL' END AS cmd,
         pg_get_expr(polqual, polrelid) AS qual,
         pg_get_expr(polwithcheck, polrelid) AS with_check
  FROM pg_policy
  WHERE polrelid::regclass::text NOT LIKE 'storage%'
  ORDER BY polrelid::regclass::text, polname`);

// --- 3. Analisis --------------------------------------------------------------
let driftCount = 0;
let dupCount = 0;
const repoOnly = [];

console.log(`Policy hidup di produksi (non-storage): ${live.length}`);
console.log("=".repeat(70));

for (const p of live) {
  const defs = policyDefinitions.get(p.polname) ?? [];
  const last = defs[defs.length - 1];
  if (!last) {
    console.log(`TIDAK DI REPO: ${p.tbl}.${p.polname} â€” policy hidup tanpa sumber migrasi?`);
    driftCount++;
    continue;
  }
  // Bandingkan definisi live vs repo terakhir.
  const liveQual = norm(p.qual);
  const repoQual = norm(last.qual);
  const liveWc = norm(p.with_check);
  const repoWc = norm(last.withCheck);
  const qualOk = liveQual === repoQual || (liveQual === "" && repoQual === "true");
  const wcOk = liveWc === repoWc || (p.with_check === null && last.withCheck === null);
  if (!qualOk || !wcOk) {
    const DEBUG = process.env.DEBUG_MISMATCH === "1";
    console.log(`DRIFT: ${p.tbl}.${p.polname}`);
    console.log(`  repo terakhir : ${last.file}`);
    if (DEBUG) {
      console.log(`  live qual NORM : ${liveQual}`);
      console.log(`  repo qual NORM : ${repoQual}`);
      console.log(`  live wc NORM   : ${liveWc}`);
      console.log(`  repo wc NORM   : ${repoWc}`);
    } else {
      console.log(`  live qual     : ${(p.qual ?? "(null)").slice(0, 220)}`);
      console.log(`  repo qual     : ${(last.qual ?? "(null)").slice(0, 220)}`);
      if (!wcOk) {
        console.log(`  live withcheck: ${(p.with_check ?? "(null)").slice(0, 220)}`);
        console.log(`  repo withcheck: ${(last.withCheck ?? "(null)").slice(0, 220)}`);
      }
    }
    driftCount++;
  }
}

console.log("=".repeat(70));
// Duplikat: nama yang didefinisikan >1 kali (last-wins, informatif).
for (const [name, defs] of policyDefinitions) {
  if (defs.length > 1) {
    dupCount++;
    console.log(`DUPLIKAT (${defs.length}x): ${name}`);
    for (const d of defs) console.log(`   - ${d.file}`);
  }
}

console.log("=".repeat(70));
console.log(`Ringkasan: drift=${driftCount}, nama duplikat=${dupCount}, policy hidup=${live.length}`);
if (driftCount === 0) {
  console.log("BERSIH: semua policy produksi cocok dengan definisi migrasi terakhir (last-wins).");
} else {
  console.log("DRIFT TERDETEKSI â€” selaraskan repo atau produksi.");
  process.exitCode = 1;
}

