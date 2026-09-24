import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { plainErrors, registeredSessionFiles } from '../scripts/session-errors-scan.mjs';

// Every MOUSE_DRIVERS module runs on the shared session core
// (lib/protocols/core/session.ts). These checks keep what the core owns out of
// the family files: the host's disconnect events, closing and owning the
// device, the write-phase events, the error type, and the bounds around every
// device call.

const require = createRequire(import.meta.url);
const ts = require('typescript');
const root = fileURLToPath(new URL('..', import.meta.url));
const DEVICE_CALLS = new Set(['sendFeatureReport', 'sendReport', 'receiveFeatureReport']);
const CORE_OWNED = {
  navigator: 'navigator: the registry passes hidApi to the session',
  createHidCloser: 'createHidCloser: the core closes the device',
  emitWritePhase: 'emitWritePhase: the core emits write phases through sending() and verifying()',
};

const isThisCall = (node, method) => ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
  && node.expression.expression.kind === ts.SyntaxKind.ThisKeyword && node.expression.name.text === method;

/** The name of a device report call such as `this.device.sendReport!(...)`, or undefined. */
function deviceCall(node) {
  if (!ts.isCallExpression(node)) return undefined;
  let callee = node.expression;
  while (ts.isNonNullExpression(callee)) callee = callee.expression;
  return ts.isPropertyAccessExpression(callee) && DEVICE_CALLS.has(callee.name.text) ? callee.name.text : undefined;
}

/** The function `this.io(fn)` bounds, or the `send` of an object passed to `this.request({...})`. */
function isBoundedIo(fn) {
  const parent = fn.parent;
  if (isThisCall(parent, 'io') && parent.arguments[0] === fn) return true;
  const sendOwner = ts.isPropertyAssignment(parent) && parent.name.getText() === 'send' ? parent
    : ts.isMethodDeclaration(fn) && fn.name.getText() === 'send' ? fn : undefined;
  const literal = sendOwner?.parent;
  return !!literal && ts.isObjectLiteralExpression(literal) && isThisCall(literal.parent, 'request') && literal.parent.arguments[0] === literal;
}

/** A device call is bounded when the nearest function around it is an io() op or a request send(). */
function insideBoundedIo(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionLike(parent)) return isBoundedIo(parent);
  }
  return false;
}

/** An owner map keyed by any object, the way each family claimed its device before the core. */
const isOwnerMap = node => ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'WeakMap'
  && node.typeArguments?.[0]?.kind === ts.SyntaxKind.ObjectKeyword;

/** The error class a heritage clause extends, when it is not DeviceError. */
function foreignErrorBase(node) {
  if (!ts.isHeritageClause(node) || node.token !== ts.SyntaxKind.ExtendsKeyword) return undefined;
  const base = node.types[0]?.expression;
  return base && ts.isIdentifier(base) && /Error$/.test(base.text) && base.text !== 'DeviceError' ? base.text : undefined;
}

/** Everything in one session file that belongs to the shared core, as `line: reason`. */
export function structureProblems(text, file = 'session.ts') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const problems = [];
  const report = (node, reason) => problems.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${reason}`);
  const visit = node => {
    if (ts.isIdentifier(node) && Object.hasOwn(CORE_OWNED, node.text)) report(node, CORE_OWNED[node.text]);
    if (isOwnerMap(node)) report(node, 'new WeakMap<object, ...>: the core owns the device');
    const base = foreignErrorBase(node);
    if (base) report(node, `extends ${base}: session errors extend DeviceError`);
    const call = deviceCall(node);
    if (call && !insideBoundedIo(node)) report(node, `${call}() outside this.io() or a request send()`);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return problems;
}

const files = registeredSessionFiles(root);

test('the scan covers every MOUSE_DRIVERS module, HID++ included', () => {
  assert.ok(files.length > 1);
  assert.ok(files.includes('lib/protocols/runtime.ts'));
  for (const file of files) assert.ok(existsSync(join(root, file)), file);
});

for (const file of files) {
  const text = readFileSync(join(root, file), 'utf8');
  test(`${file} leaves lifecycle, write phases and device bounds to the core`, () => {
    assert.deepEqual(structureProblems(text, file), []);
  });
  test(`${file} gives every error a code`, () => {
    assert.deepEqual(plainErrors(text, file), []);
  });
}

test('the structure checks find each pattern they forbid', () => {
  const bad = [
    'const hid = navigator.hid;',
    "import { createHidCloser } from './hid-close';",
    "emitWritePhase(this, 'sending');",
    'const OWNERS = new WeakMap<object, symbol>();',
    'class ReadFailure extends Error {}',
    'class Rejection extends TypeError {}',
    'class S { async read() { return this.device.receiveFeatureReport!(0); } }',
    'class S { async write(f) { await this.sending(() => this.device.sendFeatureReport!(0, f)); } }',
    'class S { send(f) { return this.request({ accept: () => undefined, onTimeout: () => this.device.sendReport!(0, f) }); } }',
    'class S { send(f) { return this.other({ send: () => this.device.sendReport!(0, f) }); } }',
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
    "class OptionalRead extends DeviceError { constructor(m) { super('unavailable', m); } }",
    'const marks = new WeakMap<HidTransport, number>();',
    "const ok = typeof device.receiveFeatureReport === 'function';",
    '// navigator.hid is read in lib/hid.ts only',
  ];
  for (const text of good) assert.deepEqual(structureProblems(text), [], text);
});

test('the plain-error scan counts new Error() and Error(), except option checks before super()', () => {
  const text = [
    'class S extends HidSession {',
    '  constructor(options) {',
    "    if (!options.ok) throw new Error('Invalid timing.');",
    "    super(options, { label: 'S' });",
    "    if (!options.late) throw new Error('After super.');",
    '  }',
    "  read() { return Promise.reject(new Error('Plain.')); }",
    "  write() { throw Error('Bare.'); }",
    "  coded() { throw this.fail('stale', 'Coded.'); }",
    '}',
    "function helper() { throw new DeviceError('invalid-value', 'Coded.'); }",
    "function outside() { throw new Error('Plain helper.'); }",
  ].join('\n');
  assert.deepEqual(plainErrors(text).map(error => error.line), [5, 7, 8, 12]);
});
