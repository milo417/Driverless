import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { encodeGetSettings, encodeDpiStage, encodeMacDpiBuffer, encodeButtonSwap,
  encodeLiftOffDistance, encodePollingRate, encodeSaveCandidate, parseAck,
  parseSettings, sourceModelPlan, REALFORCE_R01_STATUS } from '../lib/protocols/realforce-r01-codec.ts';
import { parseBuiltinMouseProfile } from '../lib/protocols/realforce-r01-profile.ts';
import { RealforceR01ReplaySession } from '../lib/protocols/realforce-r01-session.ts';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/realforce-r01-evidence.json', import.meta.url)));
const bytes = name => Uint8Array.from(Buffer.from(fixture.packets[name], 'hex'));
const hash = value => createHash('sha256').update(value).digest('hex');
const isError = code => error => error?.code === code;
const step = (request, response, rest = {}) => ({ request: bytes(request), response: bytes(response), ...rest });
const makeSession = (transcript, timeoutMs = 1000, model = 'M02U', version = '0103') =>
  new RealforceR01ReplaySession(model, version, transcript, timeoutMs);

test('independent native instruction bytes establish the Mac packet constants', () => {
  const parts = fixture.nativeSlices;
  for (const part of Object.values(parts)) {
    assert.equal(hash(Buffer.from(part.bytesHex, 'hex')), part.sliceSha256);
    assert.equal(part.inputSha256, 'ee990482e6f99ac079333a9847708e96f8efff9532dc6a026ff1d4586234760e');
  }
  const constructor = Buffer.from(parts.constructor.bytesHex, 'hex');
  const commandsAt = constructor.indexOf(Buffer.from('48b8', 'hex')) + 2;
  assert.deepEqual([...constructor.subarray(commandsAt, commandsAt + 8)], [5, 16, 17, 18, 19, 48, 80, 81]);
  const packer = Buffer.from(parts.dpiPacker.bytesHex, 'hex');
  const headerAt = packer.indexOf(Buffer.from('66c707', 'hex')) + 3;
  assert.deepEqual([...packer.subarray(headerAt, headerAt + 2)], [0x12, 0xaa]);
  const closure = Buffer.from(parts.dpiClosure.bytesHex, 'hex');
  const commandAt = closure.indexOf(Buffer.from('c70424', 'hex')) + 3;
  assert.equal(closure.readUInt32LE(commandAt), 0x50);
  assert.deepEqual(encodeMacDpiBuffer(2, true, 23), bytes('macDpiStage2EnabledCode23'));
  assert.equal(encodeDpiStage(2, true, 23)[0], 0);
  assert.equal(encodeMacDpiBuffer(2, true, 23)[0], 0x12);
});

test('golden GET, SET, save-candidate packets are literal source-derived bytes', () => {
  assert.deepEqual(encodeGetSettings('v120'), bytes('get120'));
  assert.deepEqual(encodeGetSettings('v130'), bytes('get130'));
  assert.deepEqual(encodeDpiStage(2, true, 23), bytes('dpiStage2EnabledCode23'));
  assert.deepEqual(encodeDpiStage(2, false, 23), bytes('dpiStage2DisabledCode23'));
  assert.deepEqual(encodeButtonSwap(true), bytes('swap'));
  assert.deepEqual(encodeLiftOffDistance(3), bytes('lod3'));
  assert.deepEqual(encodePollingRate(500), bytes('poll500'));
  assert.deepEqual(encodePollingRate(125), bytes('poll125'));
  assert.deepEqual(encodeSaveCandidate(), bytes('save'));
});

test('DPI stage boundaries use inverted enable and zero-based slider code', () => {
  assert.deepEqual([...encodeDpiStage(0, true, 0).slice(6, 9)], [0, 0, 0]);
  assert.deepEqual([...encodeDpiStage(3, false, 119).slice(6, 9)], [3, 1, 119]);
  for (const stage of [-1, 4, 1.5, NaN, Infinity]) assert.throws(() => encodeDpiStage(stage, true, 0), isError('argument'));
  for (const code of [-1, 120, 256, 1.5, NaN]) assert.throws(() => encodeDpiStage(0, true, code), isError('argument'));
  assert.throws(() => encodeDpiStage(0, 1, 0), isError('argument'));
  assert.throws(() => encodeButtonSwap(1), isError('argument'));
});

test('unsupported enums and firmware formats fail closed', () => {
  for (const value of [0, 250, 8000, '500']) assert.throws(() => encodePollingRate(value), isError('argument'));
  for (const value of [0, 1, 4, '2']) assert.throws(() => encodeLiftOffDistance(value), isError('argument'));
  assert.throws(() => encodeGetSettings('auto'), isError('argument'));
  assert.throws(() => sourceModelPlan('R3', '0103'), isError('evidence-gap'));
  assert.throws(() => sourceModelPlan('M02U', '1.03'), isError('argument'));
  assert.throws(() => sourceModelPlan('M02U', '0103suffix'), isError('argument'));
  assert.deepEqual(sourceModelPlan('M01U', '0102'), { variant: 'v120', pollingSelector: false, hardwareQualified: false });
  assert.deepEqual(sourceModelPlan('M02U', '0103'), { variant: 'v130', pollingSelector: true, hardwareQualified: false });
});

test('V120 decodes declared base fields without consuming speculative custom keys', () => {
  const raw = bytes('settings120');
  const settings = parseSettings(raw, 'v120');
  assert.deepEqual(settings.stages.map(s => [s.enabled, s.dpiCode, s.displayStep]),
    [[true, 3, 4], [false, 7, 8], [true, 23, 24], [true, 119, 120]]);
  assert.equal(settings.selectedStage, 2);
  assert.equal(settings.pollingHz, 500);
  assert.equal(settings.liftOffDistanceMm, 3);
  assert.equal(settings.extended, undefined);
  assert.equal(settings.uninterpretedOffset, 28);
  assert.equal(settings.uninterpreted.length, 37);
  assert.ok(settings.uninterpreted.every(value => value === 0xa5));
  raw[18] = 99;
  assert.equal(settings.raw[18], 3);
});

test('V130 decodes extended offsets and keeps the unassigned payload byte', () => {
  const settings = parseSettings(bytes('settings130'), 'v130');
  assert.deepEqual([...settings.extended.buttonsBRaw], [32, 33, 34, 35, 36, 37]);
  assert.deepEqual([...settings.extended.customKeysBRaw], [48, 49, 50, 51, 52, 53, 54, 55]);
  assert.equal(settings.extended.idleLedColorRaw, 6);
  assert.equal(settings.extended.idleLedSecondsRaw, 30);
  assert.equal(settings.uninterpretedOffset, 56);
  assert.deepEqual([...settings.uninterpreted], [0xe7, ...Array(8).fill(0xa5)]);
  assert.equal('sleepSeconds' in settings, false);
});

test('unknown field enums remain raw and never become defaults', () => {
  const raw = bytes('settings130');
  for (const offset of [17, 18, 25, 26, 27]) raw[offset] = 0xfe;
  const settings = parseSettings(raw, 'v130');
  assert.equal(settings.stages[0].enabled, undefined);
  assert.equal(settings.stages[0].displayStep, undefined);
  assert.equal(settings.stages[0].dpiCode, 254);
  assert.equal(settings.selectedStage, undefined);
  assert.equal(settings.pollingHz, undefined);
  assert.equal(settings.liftOffDistanceMm, undefined);
  assert.equal(settings.pollingCode, 254);
  assert.deepEqual(settings.raw, raw);
});

for (const [label, modify, code] of [
  ['short frame', value => value.slice(0, 64), 'length'],
  ['long frame', value => Uint8Array.from([...value, 0]), 'length'],
  ['Mac header', value => (value[0] = 0x12, value), 'signature'],
  ['signature', value => (value[1] = 0xaa, value), 'signature'],
  ['command', value => (value[3] = 5, value), 'command'],
  ['device error', value => (value[4] = 0x91, value), 'status'],
  ['fragment', value => (value[5] = 64, value), 'fragment'],
  ['declared length', value => (value[6] = 49, value), 'length'],
]) test(`rejects malformed response: ${label}`, () => {
  assert.throws(() => parseSettings(modify(bytes('settings130')), 'v130'), error =>
    error.code === code && (code !== 'status' || error.deviceStatus === 0x91));
});

test('acknowledgements keep padding but cannot stand in for GET', () => {
  assert.deepEqual(parseAck(bytes('ackDpi'), 0x50), bytes('ackDpi'));
  assert.throws(() => parseSettings(bytes('ackDpi'), 'v130'), isError('command'));
  assert.throws(() => parseAck(bytes('ackDpi'), 0xe0), isError('command'));
});

for (const [model, productId, name] of [['m01u', 0x14c, 'REALFORCE MOUSE'], ['m02u', 0x158, 'RM1 MOUSE']]) {
  test(`actual supplier XML fixture: ${model}`, () => {
    const path = `tests/fixtures/realforce-r01-${model}-profile.xml`;
    const entry = fixture.profiles.find(value => value.fixture === path);
    const source = readFileSync(new URL(`./fixtures/realforce-r01-${model}-profile.xml`, import.meta.url));
    assert.equal(hash(source), entry.sha256);
    const profile = parseBuiltinMouseProfile(source);
    assert.equal(profile.vendorId, 0x0853);
    assert.equal(profile.productId, productId);
    assert.equal(profile.interfaceNumber, 3);
    assert.equal(profile.name, name);
    assert.equal(profile.matchesFrozenIdentity, true);
    assert.equal(profile.hardwareQualified, false);
    assert.equal(profile.kind, 'builtin-mouse-profile');
    assert.ok(profile.uninterpreted.find(value => value.name === 'ButtonList').xml.includes('<Name>Button6</Name>'));
    assert.deepEqual(profile.raw, Uint8Array.from(source));
  });
}

const xmlSource = () => readFileSync(new URL('./fixtures/realforce-r01-m02u-profile.xml', import.meta.url), 'utf8');
const xmlBytes = value => new TextEncoder().encode(value);
test('unknown XML elements and identities are preserved without registration', () => {
  const text = xmlSource().replace('</MouseProfile>', '<Future><Value>abc&amp;def</Value></Future></MouseProfile>');
  const profile = parseBuiltinMouseProfile(xmlBytes(text));
  assert.equal(profile.uninterpreted.at(-1).xml, '<Future><Value>abc&amp;def</Value></Future>');
  assert.equal(new TextDecoder().decode(profile.raw), text.replace(/^\ufeff/, ''));
  const unknown = parseBuiltinMouseProfile(xmlBytes(xmlSource().replace('<ProductID>0158</ProductID>', '<ProductID>9999</ProductID>')));
  assert.equal(unknown.matchesFrozenIdentity, false);
});

for (const [name, transform] of [
  ['duplicate identity', value => value.replace('</MouseProfile>', '<ProductID>0158</ProductID></MouseProfile>')],
  ['unclosed root', value => value.replace('</MouseProfile>', '')],
  ['mismatched close', value => value.replace('</Name>', '</Wrong>')],
  ['DTD', value => '<!DOCTYPE MouseProfile SYSTEM "file:///private">' + value],
  ['entity', value => value.replace('RM1 MOUSE', '&external;')],
  ['attributes', value => value.replace('<MouseProfile>', '<MouseProfile remote="yes">')],
  ['bad identifier', value => value.replace('<VendorID>0853</VendorID>', '<VendorID>0x0853</VendorID>')],
  ['non-mouse type', value => value.replace('<Type>Mouse</Type>', '<Type>Keyboard</Type>')],
  ['mixed content', value => value.replace('<ButtonList>', '<ButtonList>text')],
  ['second root', value => value + '<MouseProfile/>'],
]) test(`XML rejects unsupported input: ${name}`, () => {
  assert.throws(() => parseBuiltinMouseProfile(xmlBytes(transform(xmlSource()))), isError('xml'));
});

test('XML size, encoding and structure limits are bounded', () => {
  assert.throws(() => parseBuiltinMouseProfile(new Uint8Array()), isError('xml'));
  assert.throws(() => parseBuiltinMouseProfile(new Uint8Array(65537)), isError('xml'));
  assert.throws(() => parseBuiltinMouseProfile(Uint8Array.of(0xff, 0xff)), isError('xml'));
  assert.throws(() => parseBuiltinMouseProfile(xmlBytes('<A>'.repeat(18) + '</A>'.repeat(18))), isError('xml'));
  assert.throws(() => parseBuiltinMouseProfile(xmlBytes('<MouseProfile>' + '<A/>'.repeat(1025) + '</MouseProfile>')), isError('xml'));
});

test('SET requires a separate GET in replay and never claims persistence', async () => {
  const session = makeSession([step('dpiStage2EnabledCode23', 'ackDpi'), step('get130', 'settings130')]);
  const result = await session.setDpiStage(2, true, 23);
  assert.equal(result.verification, 'replayed-independent-get');
  assert.equal(result.persisted, false);
  assert.equal(result.hardwareVerified, false);
  assert.equal(session.consumedSteps, 2);
  assert.equal(session.state, 'ready');
});

test('missing GET after ACK faults the replay', async () => {
  const session = makeSession([step('dpiStage2EnabledCode23', 'ackDpi')]);
  await assert.rejects(session.setDpiStage(2, true, 23), isError('transcript'));
  assert.equal(session.state, 'faulted');
  await assert.rejects(session.readSettings(), isError('closed'));
});

test('mismatching independent readback fails without retry', async () => {
  const after = bytes('settings130'); after[22] = 22;
  const session = makeSession([step('dpiStage2EnabledCode23', 'ackDpi'), { request: bytes('get130'), response: after }]);
  await assert.rejects(session.setDpiStage(2, true, 23), isError('readback'));
  assert.equal(session.consumedSteps, 2);
  assert.equal(session.state, 'faulted');
});

test('device error stops before issuing another replay command', async () => {
  const response = bytes('ackDpi'); response[4] = 3;
  const session = makeSession([{ request: bytes('dpiStage2EnabledCode23'), response }, step('get130', 'settings130')]);
  await assert.rejects(session.setDpiStage(2, true, 23), isError('status'));
  assert.equal(session.consumedSteps, 1);
});

test('model-specific polling and LoD replay use independent GET', async () => {
  const session = makeSession([step('poll500', 'ackPoll'), step('get130', 'settings130'),
    step('lod3', 'ackLod'), step('get130', 'settings130')]);
  assert.equal((await session.setPollingRate(500)).settings.pollingHz, 500);
  assert.equal((await session.setLiftOffDistance(3)).settings.liftOffDistanceMm, 3);
  assert.throws(() => makeSession([], 1000, 'M01U').setPollingRate(500), isError('evidence-gap'));
});

test('V120 read replays as an explicit layout', async () => {
  const result = await makeSession([step('get120', 'settings120')], 1000, 'M01U', '0102').readSettings();
  assert.equal(result.variant, 'v120');
});

test('concurrent operations are rejected and close aborts an in-flight read', async () => {
  const session = makeSession([step('get130', 'settings130', { delayMs: 50 })]);
  const pending = session.readSettings();
  await assert.rejects(session.readSettings(), isError('busy'));
  session.close();
  await assert.rejects(pending, isError('disconnect'));
  assert.equal(session.state, 'closed');
  session.close();
});

for (const fault of ['timeout', 'disconnect', 'io']) test(`replay failure is terminal: ${fault}`, async () => {
  const session = makeSession([{ request: bytes('get130'), fault }], 10);
  await assert.rejects(session.readSettings(), isError(fault));
  assert.equal(session.state, 'faulted');
  assert.equal(session.consumedSteps, 1);
  await assert.rejects(session.readSettings(), isError('closed'));
});

test('timeout discards late completion and preserves the terminal state', async () => {
  const session = makeSession([step('get130', 'settings130', { delayMs: 30 })], 5);
  await assert.rejects(session.readSettings(), isError('timeout'));
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(session.state, 'faulted');
});

test('input transcript mutation cannot change a running replay', async () => {
  const original = step('get130', 'settings130');
  const session = makeSession([original]);
  original.request.fill(0); original.response.fill(0);
  assert.equal((await session.readSettings()).pollingHz, 500);
});

test('no hardware callback, save permission or registry capability is exposed', () => {
  const session = makeSession([]);
  assert.throws(() => session.saveSettings(), isError('evidence-gap'));
  assert.throws(() => makeSession(() => {}), isError('argument'));
  assert.throws(() => makeSession([], 0), isError('argument'));
  assert.throws(() => makeSession([{ request: new Uint8Array(64) }]), isError('argument'));
  assert.throws(() => makeSession([{ request: bytes('get130'), delayMs: Infinity }]), isError('argument'));
  assert.equal(REALFORCE_R01_STATUS.registered, false);
  assert.equal(REALFORCE_R01_STATUS.hardwareVerified, false);
  assert.equal(REALFORCE_R01_STATUS.physicalDpiScaleVerified, false);
  assert.equal(session.mode, 'offline-replay');
});
