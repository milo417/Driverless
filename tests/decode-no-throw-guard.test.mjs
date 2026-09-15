import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { BASELINE_PATH, buildBaseline, diffBaseline, moduleImports, reachableCodecFiles, scanDecodeThrows, scanSource } from '../scripts/decode-throw-scan.mjs';

// FIX_SPEC BLOCKED-02 step 3 / PLAN_20260915 B1. Two layers:
//  1. contract assertions on the tolerant readers already merged: a VALUE problem
//     (out-of-range DPI, unknown enum code, unknown flag bit) yields issues and never
//     throws, while an identity/framing problem (length, checksum, echo) still does;
//  2. a static scan of every codec the registry reaches, frozen in a baseline, so a
//     new value throw in a decode path fails CI instead of landing unnoticed.
// Synthetic byte fixtures follow the pinned source layouts of the existing protocol
// tests; nothing here is a hardware verification claim.
const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false}});
after(() => vite.close());
const gwolves = await vite.ssrLoadModule('/lib/protocols/gwolves-codec.ts');
const eeprom = await vite.ssrLoadModule('/lib/protocols/eeprom16-codec.ts');
const extended = await vite.ssrLoadModule('/lib/protocols/hidpp-extended-codec.ts');

// ---------------------------------------------------------------------------------
// Layer 1: remediated readers. Each block states the value case (issues, no throw),
// the strict wrapper (same message), and the identity case (still throws).
// ---------------------------------------------------------------------------------

// G-Wolves HTX profile: 44 bytes, scalar pairs sum to 0x55, four-byte stage records at 12.
function scalar(bytes, offset, value) { bytes[offset] = value; bytes[offset + 1] = (85 - value) & 255; }
function stage(bytes, index, x, y = x) { const a = x / 50 - 1, b = y / 50 - 1; const flags = ((a >> 8) << 2) | ((b >> 8) << 6); bytes.set([a & 255, b & 255, flags, (85 - (a & 255) - (b & 255) - flags) & 255], 12 + index * 4); }
function profile() { const bytes = Uint8Array.from({length:44}, (_, i) => i * 3); scalar(bytes, 0, 1); scalar(bytes, 2, 3); scalar(bytes, 4, 0); stage(bytes, 0, 1600); stage(bytes, 1, 800, 850); stage(bytes, 2, 12850, 26000); return bytes; }
const stages = () => [{x:1600, y:1600}, {x:800, y:850}, {x:12850, y:26000}];

test('G-Wolves: an unknown polling code is an issue; the strict decoder throws that same reason', () => {
  const bytes = profile(); scalar(bytes, 0, 3);
  const reading = gwolves.readGWolvesProfile(bytes);
  assert.deepEqual(reading.issues, [{scope:'polling-rate', reason:'Unknown G-Wolves polling rate.'}]);
  assert.equal(reading.pollingRateHz, null);
  assert.deepEqual(reading.stages, stages());
  assert.deepEqual(reading.bytes, bytes);
  assert.throws(() => gwolves.decodeGWolvesProfile(bytes), {message:reading.issues[0].reason});
});
test('G-Wolves: an out-of-range stage or an unreviewed mode bit nulls that stage only', () => {
  const range = profile(); stage(range, 1, 800, 32050);
  const reading = gwolves.readGWolvesProfile(range);
  assert.deepEqual(reading.issues, [{scope:'dpi', stage:2, reason:'G-Wolves DPI is outside the reviewed range.'}]);
  assert.deepEqual(reading.stages, [stages()[0], null, stages()[2]]);
  assert.equal(reading.pollingRateHz, 1000);
  assert.throws(() => gwolves.decodeGWolvesProfile(range), {message:reading.issues[0].reason});
  const mode = profile(); mode[14] = 1; mode[15] = (85 - mode[12] - mode[13] - 1) & 255;
  const flagged = gwolves.readGWolvesProfile(mode);
  assert.deepEqual(flagged.issues, [{scope:'dpi', stage:1, reason:'Unreviewed G-Wolves DPI stage mode.'}]);
  assert.deepEqual(flagged.stages, [null, stages()[1], stages()[2]]);
  assert.throws(() => gwolves.decodeGWolvesProfile(mode), {message:flagged.issues[0].reason});
});
test('G-Wolves: length, scalar checksum and the stage-count/selection scalars stay fatal in the tolerant reader', () => {
  assert.throws(() => gwolves.readGWolvesProfile(profile().subarray(0, 43)), /length/);
  const checksum = profile(); checksum[3] ^= 1;
  assert.throws(() => gwolves.readGWolvesProfile(checksum), /checksum/);
  // The polling-rate scalar is read inside the tolerant block: its checksum failure is
  // an issue on that field, not a fatal one, because it locates nothing else.
  const rate = profile(); rate[1] ^= 1;
  assert.deepEqual(gwolves.readGWolvesProfile(rate).issues, [{scope:'polling-rate', reason:'Invalid G-Wolves scalar checksum.'}]);
  assert.throws(() => gwolves.decodeGWolvesProfile(rate), /checksum/);
  const selection = profile(); scalar(selection, 4, 3);
  assert.throws(() => gwolves.readGWolvesProfile(selection), /stage selection/);
  const count = profile(); scalar(count, 2, 0);
  assert.throws(() => gwolves.readGWolvesProfile(count), /stage selection/);
});

// EEPROM16 (ATK/VGN): four-byte DPI record summing to 0x55; ten-byte system row of scalar pairs.
const record = (low, high, nibbles) => Uint8Array.of(low, high, nibbles, (0x55 - low - high - nibbles) & 255);
const system = (rate, count, active) => Uint8Array.of(rate, (85 - rate) & 255, count, (85 - count) & 255, active, (85 - active) & 255, 0, 85, 0, 85);

test('EEPROM16 rate: an unknown code reads as null; the strict decoder throws', () => {
  assert.equal(eeprom.readEepromRate(16), 2000);
  assert.equal(eeprom.readEepromRate(3), null);
  assert.throws(() => eeprom.decodeEepromRate(3), {message:'Unknown EEPROM polling rate code.'});
});
test('EEPROM16 DPI: mode bit, out-of-range value and native table miss are per-axis issues; checksum and length stay fatal', () => {
  assert.deepEqual(eeprom.readEepromDpi(record(15, 31, 0), 'vgn'), {x:800, y:1600, issues:[]});
  const mode = eeprom.readEepromDpi(record(15, 31, 0x22), 'vgn');
  assert.deepEqual([mode.x, mode.y], [null, null]);
  assert.equal(mode.issues.length, 2); assert.match(mode.issues[0], /^X: mode bit set on vgn/); assert.match(mode.issues[1], /^Y: mode bit set on vgn/);
  assert.throws(() => eeprom.decodeEepromDpi(record(15, 31, 0x22), 'vgn'), {message:'Unknown EEPROM DPI mode.'});
  // x = 10050 + (255 + 3*256) * 50 = 61200, above the 42000 PAW3950Ultra threshold; y = (15 + 1) * 10.
  const range = eeprom.readEepromDpi(record(255, 15, 0x0e), 'PAW3950Ultra');
  assert.deepEqual(range, {x:null, y:160, issues:['X: decoded DPI 61200 is outside the reviewed range for PAW3950Ultra']});
  assert.throws(() => eeprom.decodeEepromDpi(record(255, 15, 0x0e), 'PAW3950Ultra'), {message:'Invalid decoded EEPROM DPI.'});
  // Code 7 exists in neither native table; code 1 is 50 DPI in both.
  const native = eeprom.readEepromDpi(record(7, 1, 0), 'PAW3311');
  assert.deepEqual(native, {x:null, y:50, issues:['X: native DPI code 7 with flags 0x0 is not in the PAW3311 table']});
  assert.throws(() => eeprom.decodeEepromDpi(record(7, 1, 0), 'PAW3311'), {message:'Unknown native EEPROM DPI code.'});
  const corrupt = record(15, 31, 0); corrupt[3] ^= 1;
  assert.throws(() => eeprom.readEepromDpi(corrupt, 'vgn'), /checksum/);
  assert.throws(() => eeprom.readEepromDpi(Uint8Array.of(15, 31, 0), 'vgn'), /checksum/);
});
test('EEPROM16 system row: a bad count/active pair or rate code is an issue; row length and scalar checksum stay fatal', () => {
  assert.deepEqual(eeprom.readEepromSystem(system(1, 6, 2)), {count:6, active:2, rate:1000, stagesUsable:true, issues:[]});
  const count = eeprom.readEepromSystem(system(1, 9, 2));
  assert.equal(count.stagesUsable, false);
  assert.deepEqual(count.issues, ['stage count 9 with active stage 2 cannot index the eight-stage table']);
  assert.throws(() => eeprom.decodeEepromSystem(system(1, 9, 2)), {message:'Invalid EEPROM active DPI stage or stage count.'});
  const rate = eeprom.readEepromSystem(system(3, 6, 2));
  assert.deepEqual([rate.rate, rate.stagesUsable, rate.issues], [null, true, ['polling rate code 3 is not in the reviewed table']]);
  assert.throws(() => eeprom.decodeEepromSystem(system(3, 6, 2)), {message:'Unknown EEPROM polling rate code.'});
  assert.throws(() => eeprom.readEepromSystem(system(1, 6, 2).subarray(0, 9)), /ten bytes/);
  const corrupt = system(1, 6, 2); corrupt[3] ^= 1;
  assert.throws(() => eeprom.readEepromSystem(corrupt), /checksum/);
});

// HID++ 2202 extended DPI (G HUB native contract): Fn1 capabilities, Fn4 LOD option list.
test('HID++ 2202 capabilities: undefined flag bits and an unbounded count are read; sensor echo and length stay fatal', () => {
  assert.deepEqual(extended.decodeExtendedCapabilities(Uint8Array.of(0, 3, 0xf3)), {lodCount:3, flags:0xf3, independentY:true, lod:true, tuning:false, unknownFlags:0xf0});
  assert.equal(extended.decodeExtendedCapabilities(Uint8Array.of(0, 200, 0)).lodCount, 200);
  assert.equal(extended.decodeExtendedCapabilities(Uint8Array.of(0, 3, 7)).unknownFlags, 0);
  assert.throws(() => extended.decodeExtendedCapabilities(Uint8Array.of(1, 3, 0)), /sensor echo is 1, expected 0/);
  assert.throws(() => extended.decodeExtendedCapabilities(Uint8Array.of(0, 3)), /reply is 2 bytes, expected at least 3/);
});
test('HID++ 2202 LOD options: value errors are tagged degradable; identity errors are not', () => {
  assert.deepEqual(extended.decodeExtendedLodOptions(Uint8Array.of(0, 0, 1, 2), 3), [0, 1, 2]);
  const degradable = error => extended.isExtendedDpiDegradable(error);
  assert.throws(() => extended.decodeExtendedLodOptions(Uint8Array.of(0, 0, 1, 2, 3, 0), 5), degradable);
  assert.throws(() => extended.decodeExtendedLodOptions(Uint8Array.of(0, 0, 1, 7), 3), degradable);
  assert.throws(() => extended.decodeExtendedLodOptions(Uint8Array.of(0, 1, 1, 2), 3), degradable);
  assert.throws(() => extended.decodeExtendedLodOptions(Uint8Array.of(1, 0, 1, 2), 3), error => !degradable(error) && /sensor echo/.test(error.message));
  assert.throws(() => extended.decodeExtendedLodOptions(Uint8Array.of(0, 0, 1), 3), error => !degradable(error) && /shorter/.test(error.message));
  assert.throws(() => extended.decodeExtendedLodOptions(new Uint8Array(0), 1), error => !degradable(error));
});

// pending: #20 compx / #21 razer / #22 pulsar. Append one block each when the PR merges,
// then move the reader into TOLERANT_READERS below. Intended assertions:
test.todo('pending #20 compx: readCompx* return issues for value problems', () => {
  // const compx = await vite.ssrLoadModule('/lib/protocols/compx-codec.ts');
  // const reading = compx.readCompxDpiStages(<stage list with one zero DPI value>, profile);
  // assert.ok(reading.issues.length); assert.equal(reading.stages[<index>], null);
  // assert.throws(() => compx.decodeCompxDpiStages(<same bytes>, profile), {message:reading.issues[0].reason});
  // assert.throws(() => compx.readCompxDpiStages(<wrong length / wrong profile echo>, profile), /length|profile/);
});
test.todo('pending #21 razer: readRazerDpiStages, readRazerPolling, readRazerCharging and decodeRazerCurrentDpiReply report issues', () => {
  // const razer = await vite.ssrLoadModule('/lib/protocols/razer-codec.ts');
  // const current = await vite.ssrLoadModule('/lib/protocols/razer-current-dpi.ts');
  // assert.deepEqual(razer.readRazerDpiStages(<table with one x/y out of range>).issues.map(i => i.stage), [<stage>]);
  // assert.equal(razer.readRazerPolling(<unknown rate code>, profile).rateHz, null);
  // assert.equal(razer.readRazerCharging(<payload[1] = 2>).charging, null);
  // assert.ok(current.decodeRazerCurrentDpiReply(<reply with unreviewed value>).issues.length);
  // assert.throws(() => razer.readRazerDpiStages(<stage echo mismatch>), /echo|mismatch/);
});
test.todo('pending #22 pulsar: readPulsarCDpi and readPulsarCRate report issues', () => {
  // const pulsar = await vite.ssrLoadModule('/lib/protocols/pulsar-cmouse-codec.ts');
  // assert.ok(pulsar.readPulsarCDpi(<record with an unsupported DPI step>, identity).issues.length);
  // assert.equal(pulsar.readPulsarCRate(<unknown polling encoding>).rateHz, null);
  // assert.throws(() => pulsar.readPulsarCDpi(<record with a bad checksum>, identity), /checksum/);
});

// ---------------------------------------------------------------------------------
// Layer 2: the static scan. The scanner's own classification is tested on a sample,
// then the live scan of the registry-reachable codecs is compared with the baseline.
// ---------------------------------------------------------------------------------

test('scanner: vocabulary, annotations, caught throws, rethrows, helpers and encoders reached from a decoder', () => {
  const sample = `
export function decodeA(data:Uint8Array):number {
  if (data.length !== 4) throw new Error('Reply length is wrong.');
  if (data[0] !== 1) throw new Error('Bad first byte'); // identity
  if (data[1] > 7) throw new Error('DPI stage is out of range.');
  if (data[2] > 1) throw new Error('Unexpected mode reply.'); // value
  const issues:string[] = [];
  try { if (data[3] > 3) throw new Error('Unknown flag bit.'); } catch (error) { issues.push(String(error)); }
  try { check(data); } catch (error) { throw error; }
  return helper(data[1]);
}
function helper(value:number):number { if (value > 5) throw new RangeError('Unsupported enum code.'); return value; }
function check(data:Uint8Array):void { try { if (data[1] === 9) throw new Error('nine'); } catch (error) { throw new Error(\`wrapped: \${String(error)}\`); } }
export function encodeA(value:number):Uint8Array { if (value > 9) throw new Error('write range'); return new Uint8Array(0); }
export const readB = (data:Uint8Array):number => data.map(byte => { if (byte > 200) throw new Error('unknown enum code'); return byte; })[0];
export function decodeC(value:number, flag:boolean):number { const bytes = encodeA(value); if (!bytes.length) throw new Error(flag ? 'empty encoding' : 'no ' + 'bytes'); return bytes[0]; }
function unreached():void { throw new Error('not reachable from a decoder'); }
export function decodeD(data:Uint8Array):number { return helper(data[2]); }
export function decodeE(data:Uint8Array):number { const err = new RangeError('DPI is out of range.'); if (data[0] > 5) throw err; return data[0]; }
function aliased(code:number):number { if (code > 3) throw new Error('unknown enum code'); return code; }
export { aliased as decodeAliased };
export class Decoder { decode():void { throw new Error('a method of an exported class is scanned'); } }
`;
  const throws = scanSource(sample, 'sample-codec.ts');
  assert.deepEqual(throws.map(({function:name, message, classification, callee, via}) => [name, callee, message, classification, via.join(',')]), [
    ['decodeA', 'Error', 'Reply length is wrong.', 'identity', ''],
    ['decodeA', 'Error', 'Bad first byte', 'comment', ''],
    ['decodeA', 'Error', 'DPI stage is out of range.', 'value', ''],
    ['decodeA', 'Error', 'Unexpected mode reply.', 'value', ''],
    ['decodeA', 'Error', 'Unknown flag bit.', 'caught', ''],
    ['decodeA', 'error', '', 'rethrow', ''],
    // Critic finding 1: a throwing helper is frozen once per CALL SITE, named by the
    // caller and the call text. helper() is reached from decodeA and decodeD, so it is
    // two entries; routing a new value check through it can no longer be invisible.
    ['decodeA \u2192 helper(data[1])', 'RangeError', 'Unsupported enum code.', 'value', 'decodeA,decodeD'],
    ['decodeD \u2192 helper(data[2])', 'RangeError', 'Unsupported enum code.', 'value', 'decodeA,decodeD'],
    ['decodeA \u2192 check(data)', 'Error', 'nine', 'value', 'decodeA'],
    ['decodeA \u2192 check(data)', 'Error', 'wrapped: ${String(error)}', 'value', 'decodeA'],
    ['decodeC \u2192 encodeA(value)', 'Error', 'write range', 'value', 'decodeC'],
    ['readB', 'Error', 'unknown enum code', 'value', ''],
    ['decodeC', 'Error', 'empty encoding | no  | bytes', 'value', ''],
    // Critic finding 2: an error built on a prior line and thrown by name is the value
    // throw it was built as, not a rethrow. Only a catch binding is a rethrow (line 9).
    ['decodeE', 'RangeError', 'DPI is out of range.', 'value', ''],
    ['aliased', 'Error', 'unknown enum code', 'value', ''],
    // Critic finding 4: hidpp-extended's decodeExtendedRangeWords is private and reached
    // only through ExtendedDpiRangeDecoder.add, so five throws were invisible.
    ['Decoder.decode', 'Error', 'a method of an exported class is scanned', 'value', ''],
  ]);
  assert.deepEqual(throws.map(entry => entry.file), Array(16).fill('sample-codec.ts'));
});
test('scanner: only value imports make a module reachable', () => {
  const sample = "import type { A } from './a';\nimport { b, type C } from './b';\nexport type { D } from './d';\nexport { e } from './e';\nimport x from 'pkg';\nimport './side';\n";
  assert.deepEqual(moduleImports(sample), ['./b', './e', 'pkg', './side']);
});
test('scan scope: codecs the registry reaches, through session and runtime modules, and nothing else', async () => {
  const files = await reachableCodecFiles(root);
  for (const file of ['gwolves-codec', 'eeprom16-codec', 'hidpp-codec', 'hidpp-extended-codec', 'compx-codec', 'razer-codec', 'pulsar-cmouse-codec', 'glorious-codec', 'mchose-codec']) assert.ok(files.includes(`lib/protocols/${file}.ts`), file);
  assert.ok(!files.includes('lib/protocols/abko-r01-codec.ts'), 'a codec no registered driver imports is out of scope');
  // razer-current-dpi.ts is a read-path module that is not named -codec (critic finding 4).
  assert.ok(files.includes('lib/protocols/razer-current-dpi.ts'), 'queue #3 must be in scope');
  assert.ok(files.every(file => /^lib\/protocols\/[a-z0-9-]+(-codec|-current-dpi)\.ts$/.test(file)));
  assert.deepEqual(files, [...files].sort((a, b) => a.localeCompare(b, 'en')));
});
test('diffBaseline: a second throw with an already-frozen message is reported, and so is a removal', () => {
  const entry = {file:'f', function:'g', message:'m'};
  const none = {annotated:[], unannotated:[]};
  assert.deepEqual(diffBaseline({value:[entry, entry]}, {value:[entry]}), {added:['f g "m"'], removed:[], ...none});
  assert.deepEqual(diffBaseline({value:[]}, {value:[entry]}), {added:[], removed:['f g "m"'], ...none});
  assert.deepEqual(diffBaseline({value:[entry]}, {}), {added:['f g "m"'], removed:[], ...none});
  assert.deepEqual(diffBaseline({value:[entry]}, {value:[entry]}), {added:[], removed:[], ...none});
  // Critic finding 6: annotations are frozen too. Silencing a value throw with
  // `// identity` is a baseline change, not an invisible one.
  assert.deepEqual(diffBaseline({value:[], annotated:[entry]}, {value:[entry], annotated:[]}),
    {added:[], removed:['f g "m"'], annotated:['f g "m"'], unannotated:[]});
  assert.deepEqual(diffBaseline({value:[entry], annotated:[]}, {value:[], annotated:[entry]}),
    {added:['f g "m"'], removed:[], annotated:[], unannotated:['f g "m"']});
});

const scan = await scanDecodeThrows(root);
const live = buildBaseline(scan);

// Remediated readers form the strict set outside the vocabulary allowlist: every throw
// the scan classifies as value must be one the program kept on purpose (a layout-
// bearing framing check, DECODE_THROW_PROGRAM.md question 2) or a degradable tag.
const TOLERANT_READERS = [
  {file:'lib/protocols/gwolves-codec.ts', function:'readGWolvesProfile', fatal:['Invalid G-Wolves DPI stage selection.']},
  {file:'lib/protocols/eeprom16-codec.ts', function:'readEepromRate', fatal:[]},
  {file:'lib/protocols/eeprom16-codec.ts', function:'readEepromDpi', fatal:[]},
  {file:'lib/protocols/eeprom16-codec.ts', function:'readEepromSystem', fatal:['EEPROM system row must contain ten bytes.']},
  {file:'lib/protocols/hidpp-extended-codec.ts', function:'decodeExtendedCapabilities', fatal:[]},
  {file:'lib/protocols/hidpp-extended-codec.ts', function:'decodeExtendedLodOptions', fatal:[], degradable:'degradable'},
  // pending: #20 compx / #21 razer / #22 pulsar
  // {file:'lib/protocols/compx-codec.ts', function:'readCompxDpiStages', fatal:[...]},
  // {file:'lib/protocols/razer-codec.ts', function:'readRazerDpiStages', fatal:[...]},
  // {file:'lib/protocols/razer-codec.ts', function:'readRazerPolling', fatal:[...]},
  // {file:'lib/protocols/razer-codec.ts', function:'readRazerCharging', fatal:[...]},
  // {file:'lib/protocols/pulsar-cmouse-codec.ts', function:'readPulsarCDpi', fatal:[...]},
  // {file:'lib/protocols/pulsar-cmouse-codec.ts', function:'readPulsarCRate', fatal:[...]},
];
test('strict set: remediated readers throw only their documented framing checks', () => {
  for (const reader of TOLERANT_READERS) {
    const own = scan.throws.filter(entry => entry.file === reader.file && entry.function === reader.function && entry.classification === 'value');
    const unexpected = own.filter(entry => !reader.fatal.includes(entry.message) && entry.callee !== reader.degradable);
    assert.deepEqual(unexpected.map(entry => `${entry.line}: ${entry.message}`), [], `${reader.file}#${reader.function}`);
    for (const message of reader.fatal) assert.ok(own.some(entry => entry.message === message), `${reader.function} still carries "${message}"; drop it from fatal if it was removed on purpose`);
  }
});
test('baseline: the live value-throw set equals tests/fixtures/decode-value-throws.baseline.json', async () => {
  let baseline = {};
  try { baseline = JSON.parse(await readFile(path.join(root, BASELINE_PATH), 'utf8')); } catch (error) { assert.fail(`missing baseline ${BASELINE_PATH}: ${error.message}; run npm run decode:scan`); }
  const {added, removed} = diffBaseline(live, baseline);
  assert.deepEqual({added, removed}, {added:[], removed:[]}, 'decode value throws changed. A new entry is a decoder that now throws on a value problem: return issues instead (see lib/protocols/gwolves-codec.ts readGWolvesProfile). A removed entry is progress: regenerate with `npm run decode:scan` and keep the shrinking baseline in the PR.');
  assert.deepEqual(live, baseline);
  assert.ok(live.counts.value > 0 && live.value.length === live.counts.value);
  assert.deepEqual(buildBaseline(await scanDecodeThrows(root)), live, 'the scan is deterministic');
});
test('npm run decode:scan:check fails on a stale baseline and names the difference', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'decode-throw-scan-'));
  const stale = path.join(dir, 'baseline.json');
  await writeFile(stale, JSON.stringify({...live, value:live.value.slice(1), counts:{...live.counts, value:live.counts.value - 1}}));
  const result = spawnSync(process.execPath, ['scripts/decode-throw-scan.mjs', '--check', '--out', stale], {cwd:root, encoding:'utf8'});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^\+ /m);
  assert.match(result.stderr, /baseline is stale: .*\(1 new, 0 removed, 0 newly annotated, 0 un-annotated\)/);
  const fresh = spawnSync(process.execPath, ['scripts/decode-throw-scan.mjs', '--check'], {cwd:root, encoding:'utf8'});
  assert.equal(fresh.status, 0, fresh.stderr);
  assert.equal(JSON.parse(fresh.stdout.trim().split('\n').pop()).check, true);
});
