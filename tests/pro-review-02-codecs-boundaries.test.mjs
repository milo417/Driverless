import assert from 'node:assert/strict';
import test from 'node:test';
import {build} from 'esbuild';
import * as scanner from '../scripts/decode-throw-scan.mjs';

// Pure codecs only: no WebHID, session, network, or physical device is opened.
const built = await build({stdin:{contents:`
  export {encodeNinjutsoV2DpiWrite} from './lib/protocols/ninjutso-codec';
  export {steelSeriesCommand} from './lib/protocols/steelseries-codec';
  export {valkyriePacket} from './lib/protocols/valkyrie-codec';
`, resolveDir:process.cwd()}, bundle:true, write:false, format:'esm', platform:'node', logLevel:'silent'});
const codec = await import(`data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`);

test('Ninjutso DPI writes reject missing array elements instead of inventing 50 DPI', () => {
  for (const stages of [new Array(1), [800, , 1600], [undefined], [NaN], [Infinity], [99], [150, 30100]]) {
    assert.throws(() => codec.encodeNinjutsoV2DpiWrite(0, stages, 30000), /DPI/, `stages ${String(stages)}`);
  }
});

test('Ninjutso valid DPI write boundaries retain the reviewed byte layout', () => {
  for (const maximum of [26000, 30000]) {
    const stages = Object.freeze([100, 150, 800, maximum]);
    const {reportId, data} = codec.encodeNinjutsoV2DpiWrite(2, stages, maximum);
    assert.equal(reportId, 5); assert.equal(data.length, 31);
    assert.deepEqual([...data.slice(0, 9)], [5, 0, 0, 1, 0, 2, 22, 0, 4]);
    stages.forEach((value, i) => assert.equal((data[9 + i * 2] | data[10 + i * 2] << 8) + 1, value / 50));
    assert.ok(data.slice(17).every(byte => byte === 0));
  }
});

test('generic command builders reject non-byte values instead of Uint8Array coercion', () => {
  for (const make of [(command, args) => codec.steelSeriesCommand(command, ...args), codec.valkyriePacket]) {
    for (const command of [-1, 256, 1.5, NaN, Infinity]) assert.throws(() => make(command, []));
    for (const args of [[-1], [256], [1.5], [NaN], [undefined], new Array(1)]) assert.throws(() => make(1, args));
    assert.deepEqual([...make(1, [0, 255]).slice(0, 3)], [1, 0, 255]);
  }
  assert.throws(() => codec.steelSeriesCommand(1, ...new Array(32).fill(0)));
  assert.throws(() => codec.valkyriePacket(1, new Array(7).fill(0)));
});

const baseline = source => scanner.buildBaseline({throws:scanner.scanSource(source, 'sample-codec.ts')});
const drift = (before, after) => Object.values(scanner.diffBaseline(baseline(after), baseline(before))).some(entries => entries.length > 0);

test('scanner freezes an opaque computed message map, not just the property expression', () => {
  const before = `const M={a:'Bad DPI.'}; export function decodeX(k:keyof typeof M){throw new Error(M[k]);}`;
  assert.ok(drift(before, before.replace("a:'Bad DPI.'", "a:'Bad DPI.',b:'Bad rate.'")));
});

test('scanner freezes additional call sites to an exported throwing helper', () => {
  const before = `export function readHelper(v:number){if(v>1)throw new Error('Bad value.');return v;} export function decodeX(v:number){return readHelper(v);}`;
  assert.ok(drift(before, before.replace('return readHelper(v);', 'readHelper(v+1);return readHelper(v);')));
});

test('scanner freezes additional call sites to a helper that catches and records its throw', () => {
  const before = `function helper(v:number){try{if(v)throw new Error('Bad flag.');}catch(e){return null;}} export function readX(v:number){return helper(v);}`;
  assert.ok(drift(before, before.replace('return helper(v);', 'helper(v+1);return helper(v);')));
});

test('scanner resolves lexical symbols rather than confusing a local axis callback with a strict global helper', () => {
  const source = `function axis(){throw new Error('Strict axis.');} export function readX(){const axis=()=>1;return axis();}`;
  assert.equal(scanner.scanSource(source).length, 0);
});

test('scanner does not misclassify a shadowing error variable as a catch rethrow', () => {
  const entries = scanner.scanSource(`export function readX(){try{}catch(error){{const error=new Error('Bad DPI.');throw error;}}}`);
  assert.equal(entries.length, 1); assert.equal(entries[0].classification, 'value'); assert.equal(entries[0].message, 'Bad DPI.');
});

test('scanner includes arrow-property methods of an exported decoder class', () => {
  const entries = scanner.scanSource(`export class Decoder{read=()=>{throw new Error('Bad value.');};}`);
  assert.equal(entries.length, 1); assert.equal(entries[0].function, 'Decoder.read');
});

test('scanner does not call a deferred callback throw locally caught by the enclosing try', () => {
  const entries = scanner.scanSource(`export function readX(){try{return ()=>{throw new Error('Bad value.');};}catch(e){return null;}}`);
  assert.equal(entries[0].classification, 'value');
});
