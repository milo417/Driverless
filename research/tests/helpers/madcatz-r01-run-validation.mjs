import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const [family, phase = "both", pattern] = process.argv.slice(2);
if (!["hud", "mojo2"].includes(family) || !["both", "tests", "types"].includes(phase)) throw new Error("Invalid validation selection");
const files = family === "hud"
  ? ["research/protocols/madcatz-r01-hud-codec.ts", "research/protocols/madcatz-r01-hud-profile.ts"]
  : ["research/protocols/madcatz-r01-mojo2-config.ts"];
const testFile = `research/tests/hid-madcatz-r01-${family}.test.mjs`;
const fixture = `research/tests/fixtures/madcatz-r01-${family}-vectors.json`;
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const output = resolve("output/reviews/brand-parallel-20260912/pro/madcatz-r01/validation");
mkdirSync(output, { recursive: true });
const inputs = [...files, testFile, fixture, "research/tests/helpers/madcatz-r01-run-validation.mjs"].map(path => ({ path, sha256: hash(path) }));
const commands = [];
if (phase !== "types") commands.push(["tests", ["--experimental-strip-types", "--test", "--test-reporter=tap", ...(pattern ? [`--test-name-pattern=${pattern}`] : []), testFile]]);
if (phase !== "tests") commands.push(["types", ["node_modules/typescript/bin/tsc", "--noEmit", "--incremental", "false", "--strict", "--target", "ES2017", "--module", "esnext", "--moduleResolution", "bundler", "--isolatedModules", "--lib", "dom,dom.iterable,esnext", "--types", "node", "--skipLibCheck", ...files]]);
let failed = false;
for (const [kind, args] of commands) {
  let attempt = 1;
  while (existsSync(resolve(output, `${family}-${kind}-${attempt}.json`))) attempt++;
  const stem = `${family}-${kind}-${attempt}`;
  const startedAt = new Date().toISOString();
  const result = spawnSync(process.execPath, args, { encoding: "utf8", timeout: 90000, maxBuffer: 8 * 1024 * 1024 });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  writeFileSync(resolve(output, stem + ".log"), stdout + "\nSTDERR\n" + stderr);
  const passed = stdout.split("\n").filter(line => /^ok \d+ - /.test(line) && !/# (?:SKIP|TODO)/.test(line));
  const classification = kind === "tests" ? {
    source: passed.filter(line => /^ok \d+ - \[source\]/.test(line)).length,
    synthetic: passed.filter(line => /^ok \d+ - \[synthetic\]/.test(line)).length,
    hardware: 0,
    failed: (stdout.match(/^not ok \d+/gm) ?? []).length,
    skipped: (stdout.match(/# SKIP/g) ?? []).length,
  } : undefined;
  const record = { startedAt, finishedAt: new Date().toISOString(), executable: process.execPath, args, cwd: process.cwd(), inputs, exitCode: result.status, signal: result.signal, error: result.error?.message, log: stem + ".log", classification };
  writeFileSync(resolve(output, stem + ".json"), JSON.stringify(record, null, 2) + "\n");
  console.log(JSON.stringify({ kind, exitCode: result.status, classification, log: stem + ".log" }));
  if (result.status !== 0) { failed = true; console.log(stdout, stderr); }
}
process.exitCode = failed ? 1 : 0;
