import { readFileSync } from "node:fs";
import ts from "typescript";

export async function loadSpeedlinkTypeScript(path) {
  if (!/^research\/protocols\/speedlink-r01-[a-z0-9-]+\.ts$/.test(path)) {
    throw new Error("Only lane-owned TypeScript may be loaded");
  }
  const source = readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2017, module: ts.ModuleKind.ESNext },
    reportDiagnostics: true,
    fileName: path,
  });
  if (result.diagnostics?.some((item) => item.category === ts.DiagnosticCategory.Error)) {
    throw new Error("TypeScript transpilation failed");
  }
  return import(`data:text/javascript;base64,${Buffer.from(result.outputText).toString("base64")}`);
}
