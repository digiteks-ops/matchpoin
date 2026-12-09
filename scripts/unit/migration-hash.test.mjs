import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { acceptedHashes, canonicalHash } from "../supabase/migration-hash.mjs";

const MIGRATION_00082 = new URL(
  "../../supabase/migrations/00082_reconcile_live_policies.sql",
  import.meta.url
);

test("hash kanonis sama untuk isi LF dan CRLF", () => {
  const lf = "CREATE TABLE t (id int);\nALTER TABLE t ADD COLUMN a int;\n";
  const crlf = lf.replace(/\n/g, "\r\n");
  assert.equal(canonicalHash(lf), canonicalHash(crlf));
});

test("perubahan isi sungguhan tetap menghasilkan hash berbeda", () => {
  const before = "CREATE TABLE t (id int);\n";
  const after = "CREATE TABLE t (id bigint);\n";
  assert.notEqual(canonicalHash(before), canonicalHash(after));
  assert.equal(acceptedHashes(before).has(canonicalHash(after)), false);
});

test("tiga bentuk line ending yang tercatat di produksi semuanya diterima", () => {
  const lf = "SELECT 1;\nSELECT 2;\n";
  const accepted = acceptedHashes(lf);
  // 1) backfill dari checkout LF
  assert.ok(accepted.has(canonicalHash(lf)));
  // 2) backfill dari checkout CRLF
  assert.ok(accepted.has(canonicalHash(lf.replace(/\n/g, "\r\n"))));
  // 3) artefak lama: semua baris LF, baris terakhir CRLF (kasus 00082)
  assert.ok(accepted.has(canonicalHash(lf.replace(/\n$/, "\r\n"))));
});

test("kasus nyata 00082 (LF + baris akhir CRLF) tidak lagi dilaporkan sebagai drift", async () => {
  // Hash yang tercatat di public.schema_migrations saat backfill 2026-12-08.
  const recorded = "524ab702584f2fbd90f6c728596306ec34824fe9859a3c3ae4875c89a17f1f69";
  const content = await readFile(MIGRATION_00082, "utf8");
  assert.equal(acceptedHashes(content).has(recorded), true);
});
