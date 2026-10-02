import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { registeredSessionModules } from '../scripts/io-trace-diff.mjs';

// Every MOUSE_DRIVERS module runs on the shared session core
// (lib/protocols/core/session.ts). This check keeps every device call in a
// family file inside the core's bounds: this.io() or a request send().

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = fileURLToPath(new URL('..', import.meta.url));
const DEVICE_CALLS = new Set(['sendFeatureReport', 'sendReport', 'receiveFeatureReport']);

const isThisCall = (node, method) =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  node.expression.expression.kind === ts.SyntaxKind.ThisKeyword &&
  node.expression.name.text === method;

/** The name of a device report call such as `this.device.sendReport!(...)`, or undefined. */
function deviceCall(node) {
  if (!ts.isCallExpression(node)) return undefined;
  let callee = node.expression;
  while (ts.isNonNullExpression(callee)) callee = callee.expression;
  return ts.isPropertyAccessExpression(callee) && DEVICE_CALLS.has(callee.name.text)
    ? callee.name.text
    : undefined;
}

/** The function `this.io(fn)` bounds, or the `send` of an object passed to `this.request({...})`. */
function isBoundedIo(fn) {
  const parent = fn.parent;
  if (isThisCall(parent, 'io') && parent.arguments[0] === fn) return true;
  const sendOwner =
    ts.isPropertyAssignment(parent) && parent.name.getText() === 'send'
      ? parent
      : ts.isMethodDeclaration(fn) && fn.name.getText() === 'send'
        ? fn
        : undefined;
  const literal = sendOwner?.parent;
  return (
    !!literal &&
    ts.isObjectLiteralExpression(literal) &&
    isThisCall(literal.parent, 'request') &&
    literal.parent.arguments[0] === literal
  );
}

/** A device call is bounded when the nearest function around it is an io() op or a request send(). */
function insideBoundedIo(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionLike(parent)) return isBoundedIo(parent);
  }
  return false;
}

/** Every device call in one session file outside the core's bounds, as `line: reason`. */
export function structureProblems(text, file = 'session.ts') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const problems = [];
  const report = (node, reason) =>
    problems.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${reason}`);
  const visit = node => {
    const call = deviceCall(node);
    if (call && !insideBoundedIo(node)) report(node, `${call}() outside this.io() or a request send()`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return problems;
}

const registry = readFileSync(join(root, 'lib/protocols/registry.ts'), 'utf8');
const files = registeredSessionModules(registry).map(module => `lib/protocols/${module}.ts`);

test('the scan covers every MOUSE_DRIVERS module, HID++ included', () => {
  assert.ok(files.length > 1);
  assert.ok(files.includes('lib/protocols/hidpp-session.ts'));
  for (const file of files) assert.ok(existsSync(join(root, file)), file);
});

for (const file of files) {
  const text = readFileSync(join(root, file), 'utf8');
  test(`${file} makes every device call through this.io() or a request send()`, () => {
    assert.deepEqual(structureProblems(text, file), []);
  });
}

test('the structure checks find each pattern they forbid', () => {
  const bad = [
    'class S { async read() { return this.device.receiveFeatureReport!(0); } }',
    'class S { async write(f) { await this.sending(() => this.device.sendFeatureReport!(0, f)); } }',
    'class S { send(f) { return this.request({ accept: () => undefined, onTimeout: () => this.device.sendReport!(0, f) }); } }',
    'class S { send(f) { return this.other({ send: () => this.device.sendReport!(0, f) }); } }'
  ];
  for (const text of bad) assert.equal(structureProblems(text).length, 1, text);
});

test('the structure checks accept the shapes the core provides', () => {
  const good = [
    'class S { read() { return this.io(() => this.device.receiveFeatureReport!(0)); } }',
    'class S { write(f) { return this.sending(() => this.io(() => this.device.sendFeatureReport!(3, f))); } }',
    'class S { ask(f) { return this.request({ send: () => this.device.sendReport!(0, f), accept: i => ({ value: i }) }); } }',
    'class S { ask(f) { return this.request({ send: async () => { await this.device.sendReport!(0, f); this.check(); }, accept: i => ({ value: i }) }); } }',
    'class S { ask(f) { return this.request({ send() { return this.device.sendReport!(0, f); }, accept: i => ({ value: i }) }); } }',
    "const ok = typeof device.receiveFeatureReport === 'function';"
  ];
  for (const text of good) assert.deepEqual(structureProblems(text), [], text);
});
