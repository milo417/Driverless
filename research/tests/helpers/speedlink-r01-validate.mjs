import { readFileSync, writeFileSync, appendFileSync, existsSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { run } from "node:test";
import { tap } from "node:test/reporters";
import ts from "typescript";

const [family, attempt = "01"] = process.argv.slice(2);
const selections = {
  decus: {
    source: "research/protocols/speedlink-r01-decus-nx-offline.ts",
    test: "research/tests/hid-speedlink-r01-decus-nx.test.mjs",
    fixtures: ["research/tests/fixtures/speedlink-r01-decus-config.bin", "research/tests/fixtures/speedlink-r01-decus-reset.bin"],
  },
  velox: {
    source: "research/protocols/speedlink-r01-velox-offline.ts",
    test: "research/tests/hid-speedlink-r01-velox.test.mjs",
    fixtures: ["research/tests/fixtures/speedlink-r01-velox-config.xml"],
  },
};
if (!selections[family] || !/^\d{2}$/.test(attempt)) throw new Error("Invalid validation selection");
const selected = selections[family];
const out = "output/reviews/brand-parallel-20260912/pro/speedlink-r01";
const stem = `${out}/${family}-validation-${attempt}`;
const hash = (data) => createHash("sha256").update(data).digest("hex");
const paths = [selected.source, selected.test, ...selected.fixtures,
  "research/tests/helpers/speedlink-r01-loader.mjs", "research/tests/helpers/speedlink-r01-validate.mjs", "tsconfig.json"];
const inputs = paths.map((path) => ({ path, sha256: hash(readFileSync(path)) }));
const signature = hash(JSON.stringify(inputs));
for (const name of readdirSync(out).filter((name) => new RegExp(`^${family}-validation-\\d{2}\\.json$`).test(name))) {
  const previous = JSON.parse(readFileSync(`${out}/${name}`, "utf8"));
  if (previous.inputSignature === signature && previous.actualExitCode === 0) {
    console.log(`Reused unchanged successful validation: ${name}`);
    process.exit(0);
  }
}
if (existsSync(`${stem}.json`)) throw new Error("Validation attempt already exists");
writeFileSync(`${stem}.stdout.txt`, "");
writeFileSync(`${stem}.stderr.txt`, "");
for (const [stream, suffix] of [[process.stdout, "stdout"], [process.stderr, "stderr"]]) {
  const original = stream.write;
  stream.write = function (chunk, ...args) {
    appendFileSync(`${stem}.${suffix}.txt`, typeof chunk === "string" ? chunk : Buffer.from(chunk));
    return original.call(this, chunk, ...args);
  };
}
const evidence = {
  family, attempt, sessionId: "wc_sess_fcde3731431a41cba972f9391864eda1",
  actualCommand: [process.execPath, ...process.argv.slice(1)],
  nodeVersion: process.version, typescriptVersion: ts.version,
  inputs, inputSignature: signature, startedAt: new Date().toISOString(),
  hardwareVerified: false, vendorCodeExecuted: false,
  processIsolation: "none", concurrency: 1,
};
process.on("exit", (code) => {
  evidence.actualExitCode = code;
  evidence.finishedAt = new Date().toISOString();
  evidence.stdoutSha256 = hash(readFileSync(`${stem}.stdout.txt`));
  evidence.stderrSha256 = hash(readFileSync(`${stem}.stderr.txt`));
  writeFileSync(`${stem}.json`, JSON.stringify(evidence, null, 2) + "\n");
});

try {
  const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
  if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
  const converted = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, process.cwd());
  const options = { ...converted.options, incremental: false, noEmit: true };
  if (options.allowImportingTsExtensions) throw new Error("Unexpected allowImportingTsExtensions");
  const program = ts.createProgram({ rootNames: [selected.source], options });
  const diagnostics = [...converted.errors, ...ts.getPreEmitDiagnostics(program)];
  const diagnosticText = ts.formatDiagnostics(diagnostics, {
    getCanonicalFileName: (path) => path, getCurrentDirectory: () => process.cwd(), getNewLine: () => "\n",
  });
  evidence.typescript = { rootNames: [selected.source], options, diagnosticCount: diagnostics.length,
    method: "TypeScript createProgram/getPreEmitDiagnostics with actual project compilerOptions; no file glob" };
  writeFileSync(`${stem}.typescript.stdout.txt`, diagnosticText || "0 diagnostics\n");
  writeFileSync(`${stem}.typescript.stderr.txt`, "");
  console.log(`TYPECHECK ${selected.source}: ${diagnostics.length} diagnostics`);
  if (diagnosticText) process.stdout.write(diagnosticText);
  let testOutput = "";
  const stream = run({ files: [resolve(selected.test)], concurrency: 1, isolation: "none" });
  for await (const chunk of stream.compose(tap)) {
    const text = String(chunk);
    testOutput += text;
    process.stdout.write(text);
  }
  writeFileSync(`${stem}.tests.tap`, testOutput);
  const count = (key) => Number([...testOutput.matchAll(new RegExp(`^# ${key} (\\d+)\\s*$`, "gm"))].at(-1)?.[1] ?? NaN);
  evidence.tests = { files: [selected.test], total: count("tests"), passed: count("pass"), failed: count("fail"),
    cancelled: count("cancelled"), skipped: count("skipped"), todo: count("todo") };
  const successful = diagnostics.length === 0 && evidence.tests.total > 0 && evidence.tests.failed === 0 &&
    evidence.tests.cancelled === 0 && evidence.tests.passed === evidence.tests.total;
  process.exitCode = successful ? 0 : 1;
} catch (error) {
  evidence.runnerError = { name: error.name, message: error.message, stack: error.stack };
  console.error(error);
  process.exitCode = 1;
}
