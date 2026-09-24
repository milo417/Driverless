import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { UNCODED_CLASS_THROWS, errorKind, extendedName, parseModule, ratchetProblems, registeredSessionFiles, uncodedErrors } from '../scripts/session-errors-scan.mjs';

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

/** The error class a class declaration extends, when that is not DeviceError or one of its subclasses. */
function uncodedErrorBase(node, parsed) {
  const base = ts.isClassLike(node) ? extendedName(node) : undefined;
  const kind = base && errorKind(base, parsed);
  return kind === 'plain' || kind === 'class' ? base : undefined;
}

/** A name the core owns, as an identifier or as a string such as globalThis['navigator']. */
const coreOwnedName = node => (ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && Object.hasOwn(CORE_OWNED, node.text);

/** Everything in one session file that belongs to the shared core, as `line: reason`. */
export function structureProblems(text, file = 'session.ts') {
  const parsed = parseModule(text, file, root), { source } = parsed;
  const problems = [];
  const report = (node, reason) => problems.push(`${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1}: ${reason}`);
  const visit = node => {
    if (coreOwnedName(node)) report(node, CORE_OWNED[node.text]);
    if (isOwnerMap(node)) report(node, 'new WeakMap<object, ...>: the core owns the device');
    const base = uncodedErrorBase(node, parsed);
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
  test(`${file} gives every new error a code`, () => {
    assert.deepEqual(ratchetProblems(file, uncodedErrors(text, file)), []);
  });
}

test('the structure checks find each pattern they forbid', () => {
  const bad = [
    'const hid = navigator.hid;',
    "const hid = globalThis['navigator'].hid;",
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
  const codecSubclass = "import { PwnageReadUnavailable } from './pwnage-codec';\nclass Unavailable extends PwnageReadUnavailable {}";
  assert.deepEqual(structureProblems(codecSubclass, 'lib/protocols/probe-session.ts'), ['2: extends PwnageReadUnavailable: session errors extend DeviceError']);
});

test('the structure checks accept the shapes the core provides', () => {
  const good = [
    'class S { read() { return this.io(() => this.device.receiveFeatureReport!(0)); } }',
    'class S { write(f) { return this.sending(() => this.io(() => this.device.sendFeatureReport!(3, f))); } }',
    'class S { ask(f) { return this.request({ send: () => this.device.sendReport!(0, f), accept: i => ({ value: i }) }); } }',
    'class S { ask(f) { return this.request({ send: async () => { await this.device.sendReport!(0, f); this.check(); }, accept: i => ({ value: i }) }); } }',
    'class S { ask(f) { return this.request({ send() { return this.device.sendReport!(0, f); }, accept: i => ({ value: i }) }); } }',
    "class OptionalRead extends DeviceError { constructor(m) { super('unavailable', m); } }",
    'class ReadTimeout extends DeviceError {}\nclass LateReply extends ReadTimeout {}',
    'const marks = new WeakMap<HidTransport, number>();',
    "const ok = typeof device.receiveFeatureReport === 'function';",
    '// navigator.hid is read in lib/hid.ts only',
  ];
  for (const text of good) assert.deepEqual(structureProblems(text), [], text);
  assert.deepEqual(structureProblems("import { HidSession } from './core/session';\nclass S extends HidSession {}", 'lib/protocols/probe-session.ts'), []);
});

test('the scan counts built-in errors, with or without new, except option checks before super()', () => {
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
    "  typed() { throw new TypeError('Typed.'); }",
    "  range() { throw RangeError('Range.'); }",
    '}',
    "function helper() { throw new DeviceError('invalid-value', 'Coded.'); }",
    "function outside() { throw new Error('Plain helper.'); }",
  ].join('\n');
  assert.deepEqual(uncodedErrors(text).map(({ line, kind }) => [line, kind]), [[5, 'plain'], [7, 'plain'], [8, 'plain'], [10, 'plain'], [11, 'plain'], [14, 'plain']]);
});

test('the scan follows relative imports to a codec error class, and keeps DeviceError subclasses coded', () => {
  const text = [
    "import { PwnageReadUnavailable } from './pwnage-codec';",
    "import { DeviceError } from './core/device-error';",
    'class ReadTimeout extends DeviceError {}',
    "function codec() { throw new PwnageReadUnavailable('Codec class.'); }",
    "function coded() { throw new ReadTimeout('timeout', 'Coded subclass.'); }",
    'function bytes() { return new Uint8Array(2); }',
  ].join('\n');
  assert.deepEqual(uncodedErrors(text, 'lib/protocols/probe-session.ts').map(({ line, kind }) => [line, kind]), [[4, 'class']]);
});

test("the ratchet fails on a plain error, and on any change to a file's allowed class count", () => {
  const [file, { count }] = Object.entries(UNCODED_CLASS_THROWS)[0];
  const plain = { line: 1, kind: 'plain', text: "new Error('x')" };
  const classes = length => Array.from({ length }, (_, index) => ({ line: 2 + index, kind: 'class', text: "new ReplyError('x')" }));
  assert.deepEqual(ratchetProblems(file, classes(count)), []);
  assert.match(ratchetProblems(file, classes(count + 1)).join('\n'), new RegExp(`${count} allowed`));
  assert.match(ratchetProblems(file, classes(count - 1)).join('\n'), new RegExp(`lower its UNCODED_CLASS_THROWS count to ${count - 1}`));
  assert.match(ratchetProblems(file, [...classes(count), plain]).join('\n'), /builds a plain error/);
  assert.match(ratchetProblems('lib/protocols/other-session.ts', classes(1)).join('\n'), /0 allowed/);
});
