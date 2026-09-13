import { readFile } from "node:fs/promises";
import ts from "typescript";

export async function loadSwitchConfig() {
  const source = await readFile(new URL("../../lib/protocols/dreammachines-r01-switch-config.ts", import.meta.url), "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
    fileName: "dreammachines-r01-switch-config.ts",
  });
  return import(`data:text/javascript;base64,${Buffer.from(compiled.outputText).toString("base64")}`);
}
