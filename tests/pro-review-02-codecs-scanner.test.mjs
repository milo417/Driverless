import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync, mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import ts from 'typescript';
import {analyzeSource, scanSource, buildBaseline, diffBaseline, readerValueThrows, moduleImports} from '../scripts/decode-throw-scan.mjs';

const file = 'sample-codec.ts';
const baseline = source => buildBaseline(analyzeSource(source, file));
const delta = (before, after) => diffBaseline(baseline(after), baseline(before));
const noRemoved = change => {
  for (const [key, entries] of Object.entries(change)) if (/removed|unannotated/i.test(key)) assert.deepEqual(entries, [], key);
};
const unchanged = (before, after) => assert.deepEqual(baseline(after), baseline(before));

test('a mixed identity/value conditional never inherits one branch allowlist', () => {
  for (const expression of ["flag ? 'Bad packet.' : 'Bad DPI.'", "unknown ?? 'Bad reply.'", "unknown || 'Bad reply.'", "'Bad ' + (flag ? 'packet.' : 'DPI.')"]) {
    const entries = scanSource(`export function readX(flag, unknown){throw new Error(${expression});}`);
    assert.equal(entries[0].classification, 'value', expression);
  }
  assert.equal(scanSource("export function readX(v){throw new Error(v ? 'Bad length.' : 'Bad checksum.');}")[0].classification, 'identity');
  assert.equal(scanSource("export function readX(v){throw new Error(v === 'reply' ? 'Bad DPI.' : 'Bad rate.');}")[0].classification, 'value');
});

test('const message maps resolve aliases, freeze wrappers and type wrappers', () => {
  const source = `const M=Object.freeze({a:'Bad length.', b:'Bad DPI.'} as const); const alias=(M satisfies Record<string,string>); export function readX(k:keyof typeof M){throw new Error(alias[k]);}`;
  const entry = scanSource(source)[0];
  assert.equal(entry.message, 'Bad length. | Bad DPI.');
  assert.equal(entry.classification, 'value');
  assert.equal(entry.contextHash, undefined);
  unchanged(source, source + '\nfunction unrelated(){return 99;}');
  const change = delta(source, source.replace("b:'Bad DPI.'", "b:'Bad DPI.',c:'Bad rate.'"));
  assert.equal(change.added.length, 1);
  assert.match(change.added[0], /Bad rate/);
  assert.equal(change.removed.length, 1);
});

test('literal property selection does not freeze unrelated map members', () => {
  const source = `const M={a:'Bad DPI.', b:'unused'}; export function readX(){throw new Error(M.a);}`;
  unchanged(source, source.replace("b:'unused'", "b:'changed'"));
  assert.equal(scanSource(source)[0].message, 'Bad DPI.');
  const dynamic = source.replace('M.a', 'M[key]');
  assert.ok(delta(dynamic, dynamic.replace("b:'unused'", "b:'Bad rate.'")).added.length > 0);
});

test('unresolved message factories freeze related dependencies only', () => {
  const source = `function reason(k){return k?'Bad DPI.':'Bad rate.';} const message=reason(1); export function readX(){throw new Error(message);}`;
  unchanged(source, source + '\nfunction unrelated(){return 42;}');
  unchanged(source, source.replace('const message=reason(1);', '/* note */ const message = reason( 1 );'));
  const change = delta(source, source.replace('Bad DPI.', 'Bad stage.'));
  assert.equal(change.opaqueAdded.length, 1);
  assert.equal(change.opaqueRemoved.length, 1);
  assert.deepEqual(change.added, []);
});

test('template dependency hashes ignore unrelated functions', () => {
  const source = 'const label = pickLabel(); export function readX(){throw new Error(`Bad ${label}.`);}';
  unchanged(source, source + '\nfunction unrelated(){return "other";}');
  assert.ok(delta(source, source.replace('pickLabel()', 'pickOtherLabel()')).opaqueAdded.length);
});

test('mutated const maps remain opaque and their writes are frozen', () => {
  const source = `const M={a:'Bad length.'}; M.a='Bad DPI.'; export function readX(k){throw new Error(M[k]);}`;
  const entry = scanSource(source)[0];
  assert.equal(entry.classification, 'value');
  assert.ok(entry.contextHash);
  assert.equal(delta(source, source.replace("M.a='Bad DPI.'", "M.a='Bad rate.'")).opaqueAdded.length, 1);
});

test('exported helpers retain their own entry and add the exact new call site', () => {
  const source = `export function readHelper(v){if(v>1)throw new Error('Bad value.');return v;} export function readX(v){return readHelper(v);}`;
  const after = source.replace('return readHelper(v);', 'readHelper(v+1);return readHelper(v);');
  const change = delta(source, after);
  assert.deepEqual(change.added, ['sample-codec.ts readX → readHelper(v + 1) "Bad value."']);
  assert.deepEqual(change.callSitesAdded, ['sample-codec.ts readX "readHelper: readHelper(v + 1)"']);
  noRemoved(change);
  assert.ok(baseline(after).value.some(entry => entry.function === 'readHelper' && entry.message === 'Bad value.'));
});

test('caught helper additions freeze the exact new caught edge without deleting old entries', () => {
  const source = `function helper(v){try{if(v)throw new Error('Bad flag.');}catch(e){return null;}} export function readX(v){return helper(v);}`;
  const change = delta(source, source.replace('return helper(v);', 'helper(v+1);return helper(v);'));
  assert.deepEqual(change.caughtAdded, ['sample-codec.ts readX → helper(v + 1) "Bad flag."']);
  assert.deepEqual(change.callSitesAdded, ['sample-codec.ts readX "helper: helper(v + 1)"']);
  assert.deepEqual(change.added, []);
  noRemoved(change);
});

test('an additional indirect wrapper call is frozen even with no direct throw', () => {
  const source = `function leaf(v){if(v)throw new Error('Bad value.');} function wrapper(v){leaf(v);} export function readX(v){wrapper(v);}`;
  const change = delta(source, source.replace('export function readX(v){wrapper(v);}', 'export function readX(v){wrapper(v);wrapper(v+1);}'));
  assert.deepEqual(change.callSitesAdded, ['sample-codec.ts readX "wrapper: wrapper(v + 1)"']);
  assert.deepEqual(change.added, []);
  noRemoved(change);
});

test('framing-only helper call sites remain outside the frozen set', () => {
  const source = `function frame(v){if(v.length!==4)throw new Error('Bad reply length.');} export function readX(v){frame(v);}`;
  unchanged(source, source.replace('frame(v);}', 'frame(v);frame(v);}'));
  assert.deepEqual(baseline(source).callSites, []);
});

test('reader guards follow indirect helpers with caller-specific roots', () => {
  const source = `function helper(v){if(v)throw new Error('Bad value.');} function wrapper(v){helper(v);} export function readA(v){wrapper(v);} export function readB(v){try{helper(v);}catch(e){return null;}}`;
  const scan = analyzeSource(source, file);
  const a = readerValueThrows(scan, file, 'readA');
  assert.equal(a.length, 1);
  assert.equal(a[0].function, 'wrapper → helper(v)');
  assert.deepEqual(a[0].readerRoots, ['readA']);
  assert.deepEqual(readerValueThrows(scan, file, 'readB'), []);
  assert.ok(buildBaseline(scan).caught.some(entry => entry.function === 'readB → helper(v)'));
});

test('lexical parameter and object key names cannot reach unrelated global helpers', () => {
  for (const body of ['const obj={axis:1};return obj.axis;', 'function axis(){return 1;} return axis();', 'const axis=()=>1;return axis();']) {
    assert.deepEqual(scanSource(`function axis(){throw new Error('Bad value.');} export function readX(){${body}}`), []);
  }
  assert.deepEqual(scanSource(`function axis(){throw new Error('Bad value.');} export function readX(axis){return axis();}`), []);
});

test('real rethrows and reassigned catch variables are distinguished', () => {
  assert.equal(scanSource('export function readX(){try{}catch(error){throw error;}}')[0].classification, 'rethrow');
  const reassigned = scanSource("export function readX(){try{}catch(error){error=new Error('Bad DPI.');throw error;}}");
  assert.equal(reassigned[0].classification, 'value');
  assert.ok(reassigned[0].contextHash);
  const shadowed = scanSource("export function readX(){try{}catch(error){{const error=new Error('Bad DPI.');throw error;}}}");
  assert.equal(shadowed.length, 1); assert.equal(shadowed[0].classification, 'value'); assert.equal(shadowed[0].message, 'Bad DPI.');
});

test('decoder class properties and private helper methods are reachable', () => {
  const source = `export class Decoder{private encodeGuard(v){if(v)throw new Error('Bad value.');} read=(v)=>this.encodeGuard(v);}`;
  const entries = readerValueThrows(analyzeSource(source, file), file, 'Decoder.read');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].function, 'Decoder.read → this.encodeGuard(v)');
});

test('a later statement annotation cannot hide an earlier value throw', () => {
  const source = `export function readX(v){if(v)throw new Error('Bad value.'); if(!v)throw new Error('Bad tag.'); // identity\n}`;
  assert.deepEqual(scanSource(source).map(entry => entry.classification), ['value', 'comment']);
});

test('an async helper rejection is not caught by a synchronous try', () => {
  const source = `async function helper(){throw new Error('Bad value.');} export function readX(){try{return helper();}catch(e){return null;}}`;
  assert.ok(readerValueThrows(analyzeSource(source, file), file, 'readX').length > 0);
  // A callback returned from the try throws later, outside it.
  const deferred = scanSource(`export function readX(){try{return ()=>{throw new Error('Bad value.');};}catch(e){return null;}}`);
  assert.equal(deferred[0].classification, 'value');
});

test('all-type named imports do not widen registry reachability', () => {
  assert.deepEqual(moduleImports("import {type A} from './a'; export {type B} from './b'; import {c,type D} from './c';"), ['./c']);
});

test('Aerox strict branches are compile-time exhaustive', () => {
  const raw = readFileSync('lib/protocols/steelseries-aerox-codec.ts', 'utf8');
  const body = raw.slice(raw.indexOf('export function decodeAeroxTable'), raw.indexOf('export function verifyAeroxSlot'));
  const prefix = `type AeroxTable={count:number}; declare function readAeroxTable(bytes:unknown):{table:AeroxTable|null;issues:{[index:number]:{field:'stage-layout'|'dpi-code'}}};`;
  const compile = text => {
    const name = path.resolve('aerox-exhaustiveness.ts');
    const options = {noLib:true, noResolve:true, strict:true, target:ts.ScriptTarget.ESNext};
    const host = ts.createCompilerHost(options);
    host.getSourceFile = f => f === name ? ts.createSourceFile(name, text, ts.ScriptTarget.ESNext, true) : undefined;
    const program = ts.createProgram([name], options, host);
    return program.getSemanticDiagnostics().filter(d => [1360, 2322].includes(d.code));
  };
  const source = prefix + body.replace('bytes: Uint8Array', 'bytes: unknown');
  assert.equal(compile(source).length, 0);
  for (const field of ['stage-layout', 'dpi-code']) {
    const mutated = source.replace(new RegExp(`  if \\(field === '${field}'\\)[^\\n]+\\n`), '');
    assert.notEqual(mutated, source);
    assert.equal(compile(mutated).length, 1, field);
  }
  const widened = compile(source.replace("field:'stage-layout'|'dpi-code'", "field:'stage-layout'|'dpi-code'|'new-field'"));
  assert.equal(widened.length, 1);
  assert.equal(widened[0].code, 2322);
});

test('CLI rejects stale opaque and call-site lists', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pro-codecs-baseline-'));
  try {
    const base = JSON.parse(readFileSync('tests/fixtures/decode-value-throws.baseline.json', 'utf8'));
    for (const field of ['opaque', 'callSites']) {
      assert.ok(base[field]?.length, field);
      const out = path.join(dir, field + '.json');
      writeFileSync(out, JSON.stringify({...base, [field]:base[field].slice(1)}));
      const result = spawnSync(process.execPath, ['scripts/decode-throw-scan.mjs', '--check', '--out', out], {encoding:'utf8', timeout:30000, maxBuffer:1024 * 1024});
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, new RegExp(`^\\+ ${field} `, 'm'));
    }
  } finally {rmSync(dir, {recursive:true, force:true});}
});
