#!/usr/bin/env node
// Lists the plain errors in the registered family session files.
//
//   node scripts/session-errors-scan.mjs          print every plain error, per file
//   node scripts/session-errors-scan.mjs --check  exit 1 when any file has one
//
// A session error carries a code (this.fail(code, message) or
// new DeviceError(code, message)), so the UI can explain it in zh and en. A
// plain `new Error(...)` or `Error(...)` reaches the UI as 'unclassified'.
//
// This is a ratchet that has reached its floor: every registered file is at
// zero. The only plain errors left are the option checks a constructor runs
// before super(), because the session does not exist yet to give them a code.
// A new family, or a new throw site, has to use a code.

import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registeredSessionModules } from './io-trace-diff.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

/** The module files of every MOUSE_DRIVERS entry, e.g. 'lib/protocols/incott-session.ts'. */
export function registeredSessionFiles(root = repoRoot) {
  const registry = readFileSync(join(root, 'lib/protocols/registry.ts'), 'utf8');
  return registeredSessionModules(registry).map(module => `lib/protocols/${module}.ts`);
}

const isErrorConstruction = node => (ts.isNewExpression(node) || ts.isCallExpression(node))
  && ts.isIdentifier(node.expression) && node.expression.text === 'Error';

const isSuperCall = statement => ts.isExpressionStatement(statement) && ts.isCallExpression(statement.expression)
  && statement.expression.expression.kind === ts.SyntaxKind.SuperKeyword;

/** True for a node inside a constructor, in a statement before its super() call. */
function beforeSuper(node) {
  let statement = node;
  for (let parent = node.parent; parent; statement = parent, parent = parent.parent) {
    if (ts.isFunctionLike(parent) && !ts.isConstructorDeclaration(parent)) return false;
    if (ts.isBlock(parent) && ts.isConstructorDeclaration(parent.parent)) {
      const superIndex = parent.statements.findIndex(isSuperCall);
      return superIndex >= 0 && parent.statements.indexOf(statement) < superIndex;
    }
  }
  return false;
}

/** Every `new Error(` and `Error(` in one source file, except those before super(). */
export function plainErrors(text, file = 'session.ts') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const found = [];
  const visit = node => {
    if (isErrorConstruction(node) && !beforeSuper(node)) {
      const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
      found.push({ line, text: node.getText(source).replace(/\s+/g, ' ').slice(0, 120) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** The plain errors of every registered session file, keyed by file. */
export function scanRegisteredSessions(root = repoRoot) {
  return registeredSessionFiles(root).map(file => ({ file, errors: plainErrors(readFileSync(join(root, file), 'utf8'), file) }));
}

function main(args) {
  const check = args.includes('--check');
  const results = scanRegisteredSessions();
  const total = results.reduce((sum, { errors }) => sum + errors.length, 0);
  for (const { file, errors } of results) {
    if (!errors.length) continue;
    console.log(`${file}: ${errors.length}`);
    for (const { line, text } of errors) console.log(`  ${file}:${line}  ${text}`);
  }
  console.log(`session-errors-scan: ${results.length} registered session files, ${total} plain errors`);
  if (check && total) {
    console.error('Give each of these a code: this.fail(code, message) in a session method, new DeviceError(code, message) elsewhere.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
