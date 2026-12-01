import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";

const read = (relative) => readFile(new URL(`../../${relative}`, import.meta.url), "utf8");
const srcRoot = fileURLToPath(new URL("../../src", import.meta.url));

/** Kumpulkan semua file .ts/.tsx/.mjs di bawah src/. */
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walk(full)));
    } else if (/\.(ts|tsx|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const files = await walk(srcRoot);

test("zona waktu platform adalah WITA / GMT+8", async () => {
  const utils = await read("src/lib/utils.ts");
  assert.match(utils, /export const PLATFORM_TIME_ZONE = "Asia\/Makassar"/);
  assert.match(utils, /export const PLATFORM_UTC_OFFSET = "\+08:00"/);
  assert.match(utils, /export const PLATFORM_TIME_ZONE_LABEL = "WITA"/);
});

test("tidak ada kode runtime yang memakai WIB (GMT+7)", async () => {
  const offenders = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    // WIB hanya boleh muncul di komentar penjelas di utils.ts.
    const withoutComments = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    if (/\bWIB\b/.test(withoutComments)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], `File masih memakai label WIB: ${offenders.join(", ")}`);
});

test("tidak ada offset +07:00 atau zona Asia/Jakarta di runtime", async () => {
  const offenders = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    const withoutComments = source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    if (/\+07:00/.test(withoutComments) || /Asia\/Jakarta/.test(withoutComments)) {
      offenders.push(file);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `File masih memakai offset/zona WIB: ${offenders.join(", ")}`
  );
});

test("format jam Indonesia memakai zona WITA", async () => {
  const utils = await read("src/lib/utils.ts");
  assert.match(utils, /timeZone: PLATFORM_TIME_ZONE/);
  assert.doesNotMatch(utils, /timeZone: "Asia\/Jakarta"/);
});
