#!/usr/bin/env node
// Lists the errors without a code in the registered family session files.
//
//   node scripts/session-errors-scan.mjs          print them, per file
//   node scripts/session-errors-scan.mjs --check  exit 1 when a file breaks the ratchet below
//
// A session error carries a code (this.fail(code, message), new DeviceError(code, message)
// or a subclass of DeviceError), so the UI can explain it in zh and en. Two kinds of error
// have no code and reach the UI as 'unclassified':
//
// - plain: a built-in error, such as new Error(...), Error(...) or new TypeError(...).
// - class: a class that extends a built-in error instead of DeviceError. The structure test
//   keeps such classes out of session files, so each one is a codec's, such as
//   PwnageReadUnavailable.
//
// The ratchet: every file is at zero plain errors, and has to stay there. The only plain
// errors the scan skips are the option checks a constructor runs before super(), because
// the session does not exist yet to give them a code. A few files still build a codec's
// class, because an optional read catches it by that class; UNCODED_CLASS_THROWS lists them
// with the reason. Those counts may only go down: a count above the table fails, and a
// count below it fails until the table is lowered to match.
//
// Only errors built in session files count. A codec function that throws its own class,
// such as decodePwnageReply, is left to that codec's decode-throw audit.

import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registeredSessionModules } from './io-trace-diff.mjs';

const require = createRequire(import.meta.url);
const ts = require('typescript');
const repoRoot = fileURLToPath(new URL('..', import.meta.url));

const BUILT_IN_ERRORS = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError']);

/** Session files that still build a codec's error class: how many times, and why. */
export const UNCODED_CLASS_THROWS = {
  'lib/protocols/corsair-session.ts': {
    count: 1,
    reason: 'CorsairReplyMismatch when no reply matches: optional() catches it by class to leave out lift-off distance and angle snapping.',
  },
  'lib/protocols/endgame-profile-session.ts': {
    count: 1,
    reason: 'EndgameProfileResponseError when no completed reply comes: connect() catches it by class to treat the firmware version as optional.',
  },
  'lib/protocols/pwnage-session.ts': {
    count: 2,
    reason: "PwnageReadUnavailable: the optional reads catch it by class and publish String(error), 'Error: ...', as the issue text.",
  },
};

/** The module files of every MOUSE_DRIVERS entry, e.g. 'lib/protocols/incott-session.ts'. */
export function registeredSessionFiles(root = repoRoot) {
  const registry = readFileSync(join(root, 'lib/protocols/registry.ts'), 'utf8');
  return registeredSessionModules(registry).map(module => `lib/protocols/${module}.ts`);
}

/** A parsed module: its syntax tree, its path from the root, and the root its imports resolve against. */
export function parseModule(text, file = 'session.ts', root = repoRoot) {
  return { source: ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS), file, root };
}

const importedModules = new Map();

/** The module a relative import names, parsed once. Undefined when it is not a .ts file, e.g. JSON. */
function importedModule(from, specifier) {
  const file = join(dirname(from.file), `${specifier}.ts`);
  const path = join(from.root, file);
  if (!importedModules.has(path)) {
    importedModules.set(path, existsSync(path) ? parseModule(readFileSync(path, 'utf8'), file, from.root) : undefined);
  }
  return importedModules.get(path);
}

function classDeclaration(parsed, name) {
  return parsed.source.statements.find(statement => ts.isClassDeclaration(statement) && statement.name?.text === name);
}

/** The name in a class's extends clause, or undefined. */
export function extendedName(declaration) {
  const clause = declaration.heritageClauses?.find(heritage => heritage.token === ts.SyntaxKind.ExtendsKeyword);
  const base = clause?.types[0]?.expression;
  return base && ts.isIdentifier(base) ? base.text : undefined;
}

/** The module and exported name behind a name the module imports from a relative path. */
function importedName(parsed, name) {
  for (const statement of parsed.source.statements) {
    const bindings = ts.isImportDeclaration(statement) ? statement.importClause?.namedBindings : undefined;
    const element = bindings && ts.isNamedImports(bindings) ? bindings.elements.find(item => item.name.text === name) : undefined;
    if (!element) continue;
    const specifier = statement.moduleSpecifier.text;
    return { parsed: specifier.startsWith('.') ? importedModule(parsed, specifier) : undefined, name: element.propertyName?.text ?? name };
  }
  return undefined;
}

/**
 * What `new name(...)` builds in a module: 'coded' for DeviceError and its
 * subclasses, 'plain' for a built-in error, 'class' for any other class that
 * extends a built-in error, or undefined for anything else. Follows extends
 * clauses through the module and the modules it imports by relative path.
 */
export function errorKind(name, parsed) {
  if (name === 'DeviceError') return 'coded';
  const declaration = classDeclaration(parsed, name);
  if (declaration) {
    const base = extendedName(declaration);
    const kind = base && errorKind(base, parsed);
    return kind === 'plain' ? 'class' : kind;
  }
  const imported = importedName(parsed, name);
  if (imported) return imported.parsed && errorKind(imported.name, imported.parsed);
  return BUILT_IN_ERRORS.has(name) ? 'plain' : undefined;
}

/** The kind of error a `new X(...)` or `X(...)` builds. Only a built-in error works without new. */
function builtErrorKind(node, parsed) {
  if (!(ts.isNewExpression(node) || ts.isCallExpression(node)) || !ts.isIdentifier(node.expression)) return undefined;
  if (ts.isCallExpression(node) && !BUILT_IN_ERRORS.has(node.expression.text)) return undefined;
  return errorKind(node.expression.text, parsed);
}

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

/** Every error without a code that one session file builds, except the checks before super(). */
export function uncodedErrors(text, file = 'session.ts', root = repoRoot) {
  const parsed = parseModule(text, file, root);
  const found = [];
  const visit = node => {
    const kind = builtErrorKind(node, parsed);
    if ((kind === 'plain' || kind === 'class') && !beforeSuper(node)) {
      const line = parsed.source.getLineAndCharacterOfPosition(node.getStart(parsed.source)).line + 1;
      found.push({ line, kind, text: node.getText(parsed.source).replace(/\s+/g, ' ').slice(0, 120) });
    }
    ts.forEachChild(node, visit);
  };
  visit(parsed.source);
  return found;
}

/** Why one file fails the ratchet, one message per reason; empty when it passes. */
export function ratchetProblems(file, errors) {
  const problems = errors.filter(error => error.kind === 'plain').map(error => `${file}:${error.line} builds a plain error: ${error.text}`);
  const classes = errors.filter(error => error.kind === 'class').length;
  const allowed = UNCODED_CLASS_THROWS[file]?.count ?? 0;
  if (classes > allowed) problems.push(`${file} builds ${classes} error classes without a code, ${allowed} allowed`);
  if (classes < allowed) problems.push(`${file} builds ${classes} error classes without a code: lower its UNCODED_CLASS_THROWS count to ${classes}`);
  return problems;
}

/** The errors without a code of every registered session file, keyed by file. */
export function scanRegisteredSessions(root = repoRoot) {
  return registeredSessionFiles(root).map(file => ({ file, errors: uncodedErrors(readFileSync(join(root, file), 'utf8'), file, root) }));
}

function main(args) {
  const results = scanRegisteredSessions();
  for (const { file, errors } of results) {
    for (const { line, kind, text } of errors) console.log(`${file}:${line}  ${kind}  ${text}`);
  }
  const total = kind => results.reduce((sum, { errors }) => sum + errors.filter(error => error.kind === kind).length, 0);
  console.log(`session-errors-scan: ${results.length} registered session files, ${total('plain')} plain errors, ${total('class')} error classes without a code`);
  const problems = results.flatMap(({ file, errors }) => ratchetProblems(file, errors));
  if (args.includes('--check') && problems.length) {
    for (const problem of problems) console.error(problem);
    console.error('Give each new error a code: this.fail(code, message) in a session method, new DeviceError(code, message) elsewhere.');
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main(process.argv.slice(2));
