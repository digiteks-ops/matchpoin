import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");

const dashboard = await read("src/app/(protected)/dashboard/page.tsx");
const profile = await read("src/app/(protected)/profile/page.tsx");
const playerDetail = await read("src/app/players/[id]/page.tsx");
const landing = await read("src/app/page.tsx");
const layout = await read("src/app/layout.tsx");
const footer = await read("src/components/layout/footer.tsx");
const migration = await read("supabase/migrations/00051_retire_legacy_decimal_rating.sql");

test("semua tampilan kategori memakai label MPR yang sama", () => {
  for (const source of [dashboard, profile, playerDetail]) {
    assert.match(source, /mprCategoryLabel/);
    assert.doesNotMatch(source, />= 2500/);
    assert.doesNotMatch(source, />= 1500/);
  }
});

test("skala UTR/DTR desimal tidak lagi dikonversi", () => {
  assert.match(migration, /DROP FUNCTION IF EXISTS public\.dtr_convert_legacy_rating\(NUMERIC\)/);
  assert.match(migration, /Legacy 1\.00-10\.00 UTR\/DTR scale is retired/);
  assert.match(migration, /SET DEFAULT 1000\.00/);
  assert.match(migration, /current_rating <= 10/);
  assert.match(migration, /peak_rating <= 10/);
});

test("tagline mengutamakan Track Your Rating and Improve", () => {
  assert.match(landing, /Track Your Rating and Improve\./);
  assert.doesNotMatch(landing, /Find Your Match\. Play Your Best\./);
  assert.match(layout, /Track Your Rating and Improve/);
  assert.match(layout, /track your rating/);
  assert.match(footer, /Track Your Rating and Improve\./);
});