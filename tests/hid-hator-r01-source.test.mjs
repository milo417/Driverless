import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIni, uniqueSection, iniValue } from '../lib/protocols/hator-r01-common.ts';
import { parseHubCatalog, HATOR_HUB_SOURCES } from '../lib/protocols/hator-r01-hub-catalog.ts';
import { parseWiredProfile, parseWiredDeviceCandidates } from '../lib/protocols/hator-r01-wired-profile.ts';
import { rawFixture, textFixture, jsonFixture, sha256, golden } from './helpers/hator-r01-fixtures.mjs';

const native = jsonFixture('native-evidence.json');
const index = jsonFixture('source-index.json');

test('[source] frozen input and exact vendor fixture bytes', () => {
  assert.equal(index.sourceManifestSha256, 'b399814c21f273ded4221c23617a16f7e716b01074e41487db914e496be77c9c');
  assert.equal(index.files.length, 9);
  for (const entry of index.files) {
    const value = rawFixture(entry.fixture.replace('hator-r01-', ''));
    assert.equal(value.length, entry.bytes);
    assert.equal(sha256(value), entry.sha256);
    assert.equal(entry.classification, 'vendor-static-source');
  }
});

test('[source] equal MouseHUB versions retain different installers and bodies', () => {
  const [a, b] = native.inventories[0].families;
  assert.notEqual(a.installer.sha256, b.installer.sha256);
  assert.notEqual(a.applications[0].sha256, b.applications[0].sha256);
  assert.equal(a.applications[0].sha256, HATOR_HUB_SOURCES['quasar-ultima'].applicationSha256);
  assert.equal(b.applications[0].sha256, HATOR_HUB_SOURCES['quasar-standard'].applicationSha256);
  assert.equal(HATOR_HUB_SOURCES['quasar-ultima'].version, HATOR_HUB_SOURCES['quasar-standard'].version);
});

test('[source] shared x64 HIDUsb evidence does not merge the x86 components', () => {
  const families = [...native.inventories[0].families, ...native.inventories[1].families];
  const x64 = families.map((f) => f.resources.find((r) => r.path.endsWith('/Sys64/HIDUsb.dll')).sha256);
  assert.deepEqual(x64, Array(3).fill('abbc0a8175fe91471ae6e082abacd69137ac725f22079104478e6ff0b7a9e6e1'));
  const x86 = families.map((f) => f.resources.find((r) => r.path.endsWith('/Sys32/HIDUsb.dll')).sha256);
  assert.equal(x86[0], x86[1]);
  assert.notEqual(x86[0], x86[2]);
  assert.equal(native.applications.flat().length, 7);
});

test('[source] Ultima resource distinguishes six active stages from eight stored values', () => {
  const catalog = parseHubCatalog(textFixture('quasar-ultima.ini'), 'quasar-ultima');
  assert.equal(catalog.drives.length, 8);
  assert.equal(catalog.identityStatus, 'configured-candidates-only');
  assert.deepEqual(catalog.vendorCandidates, [0x379a]);
  assert.equal(catalog.interfaceId, 1);
  assert.equal(catalog.deviceId, 5);
  assert.equal(catalog.cidText, '40');
  assert.ok(catalog.drives.every((d) => d.maxActiveStages === 6 && d.configuredKeyCount === 6));
  assert.deepEqual(catalog.drives[0].dpiValues, [400, 800, 1000, 1200, 1600, 3200, 6000, 8000]);
  assert.deepEqual(catalog.drives[0].defaultKeyEntries[4], { key: 'KeyParam5', bytes: [1, 0, 0], suffix: ['Ctrl+A'] });
});

test('[source] standard Quasar duplicate Drive8 and missing Drive10 stay unresolved', () => {
  const catalog = parseHubCatalog(textFixture('quasar-standard.ini'), 'quasar-standard');
  const repeated = catalog.drives.filter((d) => d.section.name === 'Drive8');
  assert.deepEqual(repeated.map((d) => d.midText), ['18', '23']);
  assert.equal(catalog.declaredDeviceCount, 10);
  assert.ok(catalog.warnings.includes('Duplicate section [Drive8] remains unresolved'));
  assert.ok(catalog.warnings.includes('Missing [Drive10]'));
  assert.equal(catalog.document.duplicateSections[0], 'Drive8');
});

test('[source] wireless VID and PID candidates remain independent lists', () => {
  const catalog = parseHubCatalog(textFixture('wireless.ini'), 'pulsar3-wireless');
  assert.deepEqual(catalog.vendorCandidates, [0x3554, 0x379a]);
  assert.equal(catalog.drives.length, 11);
  assert.equal(catalog.deviceId, 8);
  assert.deepEqual(catalog.productCandidates.Wireless4_PID, [0xf517, 0x3901]);
  assert.deepEqual(catalog.productCandidates.Wireless8_PID, [0x3900]);
  assert.ok(catalog.productCandidates.USB_PID.includes(0x3900));
  assert.ok(catalog.drives.every((d) => d.configuredKeyCount === 7 && d.defaultKeyEntries.length === 6));
  assert.equal(iniValue(uniqueSection(catalog.document, 'Hello'), 'B'), '4');
});

test('[source] sensor resource range mode remains explicit', () => {
  const catalog = parseHubCatalog(textFixture('wireless.ini'), 'pulsar3-wireless');
  const high = catalog.drives.find((d) => d.midText === '19');
  const low = catalog.drives.find((d) => d.midText === '20');
  assert.equal(high.sensorText, '3950');
  assert.deepEqual(high.dpiSegments, [{ min: 50, max: 30000, step: 50 }]);
  assert.equal(high.dpiModeByte, 0);
  assert.equal(low.sensorText, '3950');
  assert.equal(low.dpiSegments[0].max, 26000);
  assert.ok(catalog.drives.some((d) => d.sensorText === '3311' && d.dpiModeByte === 0x22));
});

test('[source] alternate wireless 1.ini does not overwrite Config.ini', () => {
  assert.equal(sha256(rawFixture('wireless-alternate.ini')), '5a8e72e6d93a0dd050fe72d3d4ef996cd2d309884a6346ed23185a4b05515c82');
  assert.notEqual(sha256(rawFixture('wireless-alternate.ini')), sha256(rawFixture('wireless.ini')));
  assert.equal(sha256(rawFixture('wireless.ini')), HATOR_HUB_SOURCES['pulsar3-wireless'].configSha256);
});

test('[source] native Qt dispatch preserves each package report-rate mapping', () => {
  const expected = [8, 4, 2, 1, 16, 32, 64];
  assert.equal(native.rates.length, 6);
  for (const route of native.rates) {
    const count = route.index === 2 && route.class === 'SensorRateB' ? 6 : 7;
    assert.equal(route.routes.length, count);
    assert.deepEqual(route.routes.map((r) => r.code), expected.slice(0, count));
    for (const r of route.routes) {
      assert.equal(sha256(Buffer.from(r.handler.hex, 'hex')), r.handler.sha256);
      assert.equal(r.handler.size, 64);
    }
  }
});

test('[source] wired current candidate IDs and endpoint hints remain unregistered', () => {
  const { candidates } = parseWiredDeviceCandidates(textFixture('wired-devices.ini'));
  assert.deepEqual(candidates.map((c) => [c.vendorId, c.productId]), [[0x379a, 0x3909], [0x379a, 0x3910], [0x379a, 0x3920]]);
  for (const c of candidates) {
    assert.deepEqual([c.usagePage, c.usage, c.usagePage2, c.usage2], [0xff00, 0xff00, 0xff03, 0xf0]);
    assert.equal(c.configuredReportLength, 64);
    assert.equal(c.encoded, false);
    assert.equal(c.identityStatus, 'configured-candidate-only');
  }
});

test('[source] legacy wired templates expose different identities and sensors', () => {
  const legacy = parseWiredDeviceCandidates(textFixture('wired-apconfig.ini'));
  assert.deepEqual(legacy.candidates.map((c) => [c.vendorId, c.productId]), [[0x04d9, 0x8008], [0x379a, 0x3910]]);
  assert.equal(iniValue(uniqueSection(legacy.document, 'mouse'), 'sensorType'), '3395');
  const second = parseIni(textFixture('wired-apconfig-3327.ini'));
  assert.equal(iniValue(uniqueSection(second, 'mouse'), 'sensorType'), '3327');
  assert.notEqual(sha256(rawFixture('wired-apconfig.ini')), sha256(rawFixture('wired-apconfig-3327.ini')));
  assert.equal(index.files.find((f) => f.fixture === 'hator-r01-wired-apconfig-3327.ini').aliases.length, 1);
});

test('[source] wired file rate index and enabled stage count have separate meanings', () => {
  const p = parseWiredProfile(textFixture('wired-default-3909.ini'));
  assert.equal(p.rateIndex, 3);
  assert.equal(p.rateHz, 1000);
  assert.equal(p.maxStages, 6);
  assert.equal(p.enabledStages, 6);
  assert.deepEqual(p.dpiValues, [400, 800, 1000, 1200, 1600, 3200, 2000, 2000]);
  assert.deepEqual(p.issues, []);
});

test('[source] host and firmware button matrices are kept separate', () => {
  const p = parseWiredProfile(textFixture('wired-default-3909.ini'));
  assert.equal(p.hostKeys.length, 16);
  assert.equal(p.firmwareKeys.length, 16);
  assert.deepEqual(p.hostKeys[0], [0, 0, 240, 0]);
  assert.deepEqual(p.firmwareKeys[0], [10, 240, 9, 0]);
  assert.deepEqual(p.hostKeys[15], [255, 0, 2, 0]);
  assert.deepEqual(p.firmwareKeys[15], [4, 0, 2, 0]);
});

test('[source] LOD presence differs between supplied wired templates', () => {
  const a = parseWiredProfile(textFixture('wired-default-3909.ini'));
  const b = parseWiredProfile(textFixture('wired-default-3910.ini'));
  assert.equal(iniValue(uniqueSection(a.document, 'mouse'), 'lod', true), '1');
  assert.equal(iniValue(uniqueSection(b.document, 'mouse'), 'lod', true), undefined);
  assert.deepEqual(a.dpiValues, b.dpiValues);
});

test('[source] current QML indexing establishes the logical P0 and P1 fields', () => {
  const fragments = native.qmlFragments;
  for (const f of fragments) assert.equal(sha256(Buffer.from(f.text)), f.sha256);
  const main = fragments.filter((f) => f.file.endsWith('_main.qml')).map((f) => f.text).join('\n');
  assert.match(main, /parameter_0\[0\] = reportRateLV\.rate/);
  assert.match(main, /parameter_1\[4\] = dpiSettingMain\.currentDpiCount/);
  assert.match(main, /i=9; i<24 ; i\+=2/);
  assert.match(main, /parameter_1\[i\+16\] = parameter_1\[i\]/);
  assert.match(main, /i=128; i<191 ; i\+=4/);
  assert.match(main, /parameter_1\[i\+3\]/);
  assert.match(main, /ui_View\.setData\("mouse\/reportRate",index\)/);
});

test('[source] binary vectors declare construction rather than device capture', () => {
  assert.equal(golden.classification, 'synthetic/source-derived');
  assert.equal(golden.hardwareCapture, false);
  assert.match(golden.derivation, /without importing or executing/);
});
