// Runs every unit test file explicitly.
//
// `node --test scripts/unit` worked up to Node 20, but Node 22 treats positional
// arguments as module paths instead of expanding a directory, which failed the CI
// unit gate with "Cannot find module .../scripts/unit". Passing the file list keeps
// the same behavior on both runtimes.
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";

const dir = path.join(import.meta.dirname, "unit");
const files = readdirSync(dir)
  .filter((name) => name.endsWith(".test.mjs"))
  .sort()
  .map((name) => path.join(dir, name));

if (files.length === 0) {
  console.error("No unit test files found in scripts/unit.");
  process.exit(1);
}

const child = spawn(process.execPath, ["--test", ...files], { stdio: "inherit" });
child.on("exit", (code, signal) => {
  if (signal) {
    console.error(`Unit test run terminated by ${signal}.`);
    process.exit(1);
  }
  process.exit(code ?? 1);
});
