import { readFile } from "node:fs/promises";
import ts from "typescript";

export async function loadBitdoR8Readonly() {
  const source = await readFile(
    new URL("../../lib/protocols/bitdo-r8-macos-readonly.ts", import.meta.url),
    "utf8",
  );
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    reportDiagnostics: true,
  });
  const errors = (result.diagnostics ?? []).filter(
    (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (errors.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(errors, {
    getCanonicalFileName: (file) => file,
    getCurrentDirectory: () => ".",
    getNewLine: () => "\n",
  }));
  return import(`data:text/javascript;base64,${Buffer.from(result.outputText).toString("base64")}`);
}
