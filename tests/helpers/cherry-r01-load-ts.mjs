import { readFileSync } from "node:fs";
import ts from "typescript";

export async function loadCherryModule(name) {
  if (!/^cherry-r01-[a-z0-9-]+\.ts$/.test(name)) throw new Error("Invalid module name");
  const url = new URL(`../../lib/protocols/${name}`, import.meta.url);
  const source = readFileSync(url, "utf8");
  const result = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    fileName: name,
  });
  return import(`data:text/javascript;base64,${Buffer.from(result.outputText).toString("base64")}`);
}
