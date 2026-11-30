// Verifikasi cepat hasil migrasi Phase 2 di database live.
import { readFile } from "node:fs/promises";

const PROJECT_REF = "flbiltsyobllkxydyufq";

const env = await readFile(new URL("../../.env.local", import.meta.url), "utf8");
const tokenLine = env.split(/\r?\n/).find((line) => line.startsWith("SUPABASE_ACCESS_TOKEN="));
const token = tokenLine.slice("SUPABASE_ACCESS_TOKEN=".length).trim().replace(/^["']|["']$/g, "");

async function query(sql) {
  const response = await fetch(
    `https://api.supabase.com/v1/projects/${PROJECT_REF}/database/query`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query: sql }),
    }
  );
  const body = await response.json().catch(() => null);
  if (!response.ok) throw new Error(JSON.stringify(body));
  return body;
}

const columns = await query(`
  SELECT column_name, column_default, is_nullable
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'matches'
    AND column_name IN ('match_kind','gender','host_role','match_finder','series_id')
  ORDER BY column_name;
`);
console.log("Kolom baru matches:", JSON.stringify(columns));

const constraints = await query(`
  SELECT conname FROM pg_constraint
  WHERE conrelid = 'public.matches'::regclass
    AND conname IN ('chk_matches_match_kind','chk_matches_gender','chk_matches_host_role')
  ORDER BY conname;
`);
console.log("Constraint:", JSON.stringify(constraints));

const seriesTable = await query(`
  SELECT table_name FROM information_schema.tables
  WHERE table_schema = 'public' AND table_name = 'match_series';
`);
console.log("Tabel match_series:", JSON.stringify(seriesTable));

const triggers = await query(`
  SELECT tgname FROM pg_trigger
  WHERE tgrelid = 'public.match_participants'::regclass AND NOT tgisinternal
    AND tgname = 'trg_match_participants_gender';
`);
console.log("Trigger gender:", JSON.stringify(triggers));

const joinMatch = await query(`
  SELECT pg_get_function_identity_arguments(p.oid) AS args,
         position('host_only' IN pg_get_functiondef(p.oid)) > 0 AS has_host_only,
         position('coaching' IN pg_get_functiondef(p.oid)) > 0 AS has_coaching
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'join_match';
`);
console.log("join_match:", JSON.stringify(joinMatch));

const sample = await query(`
  SELECT match_kind, gender, host_role, count(*)::int AS jumlah
  FROM public.matches GROUP BY 1,2,3 ORDER BY 4 DESC LIMIT 10;
`);
console.log("Sebaran data lama:", JSON.stringify(sample));
