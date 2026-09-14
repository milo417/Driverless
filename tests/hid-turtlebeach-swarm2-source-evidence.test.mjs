import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { loadEvidenceModule } from './helpers/zowie-swarm2-load-module.mjs';

const { readSwarm2ModelMetadata: model, readSwarm2AppMetadata: app,
  inspectSwarm2InstallerListing: listing, readSwarm2VersionIni: ini } =
  await loadEvidenceModule('../../lib/protocols/turtlebeach-swarm2-source-evidence.ts');
const fixture = JSON.parse(await readFile(new URL('./fixtures/turtlebeach-swarm2-r01.json', import.meta.url), 'utf8'));
const mc5 = fixture.models.find((row) => row.supportId === 453);
const kone = fixture.models.find((row) => row.supportId === 255);
const mutate = (row, edit) => {
  const raw = JSON.parse(row.body);
  edit(raw);
  return JSON.stringify(raw);
};

test('all public JSON, INI and listing fixtures retain source SHA-256', () => {
  for (const row of [...fixture.models, fixture.core, ...Object.values(fixture.ini), fixture.listing]) {
    assert.equal(createHash('sha256').update(row.body).digest('hex'), row.sha256, row.path);
  }
});

test('11 model-page identities and 12 component branches are metadata only', () => {
  assert.equal(fixture.models.length, 11);
  const rows = fixture.models.map((row) => model(row.body, row));
  assert.equal(rows.reduce((sum, row) => sum + row.components.length, 0), 12);
  for (const row of rows) {
    assert.equal(row.registered, false);
    assert.equal(row.hardwareValidated, false);
    assert.equal(row.hostConfiguration, 'unproven');
    for (const component of row.components) {
      assert.equal(component.binaryFilename, null);
      assert.equal(component.binaryDownloadUrl, null);
      assert.equal(component.physicalHidIdentity, null);
    }
  }
});

test('MC5 label 0x5030 stays an opaque component label, not a PID', () => {
  const row = model(mc5.body, mc5).components[0];
  assert.equal(row.label, 'Mouse(0x5030)');
  assert.equal(row.version, '0.0.0.2');
  assert.equal(row.release, '2026-09-10');
  assert.equal(row.physicalHidIdentity, null);
});

test('Kone XP Air brand pages keep distinct support identities and legacy software', () => {
  const legacyPage = model(kone.body, kone);
  const newer = fixture.models.find((row) => row.supportId === 340);
  const newerPage = model(newer.body, newer);
  assert.equal(legacyPage.components[0].label, 'Device');
  assert.equal(newerPage.components[0].label, 'Mouse');
  assert.equal(legacyPage.components[0].version, '1.0.0.18');
  assert.equal(newerPage.components[0].version, '1.0.0.18');
  assert.equal(legacyPage.otherSoftware[0].Name, 'ROCCAT® Swarm');
  assert.equal(legacyPage.otherSoftware[0].Driver[0][0].version, '1.0020');
});

test('transmitter metadata is a separate branch and is not firmware proof', () => {
  const component = model(kone.body, kone).components[1];
  assert.equal(component.label, 'Transmitter');
  assert.equal(component.version, '1.0.0.4');
  assert.equal(component.release, '2024-12-10');
  assert.equal(component.versionMeaning, 'vendor-Driver-component-metadata');
});

test('application 1.0.0.55 is separate from every model component version', () => {
  const core = app(fixture.core.body);
  assert.equal(core.appVersions[0].version, '1.0.0.55');
  assert.equal(core.appVersions[0].softwareDownloadId, 451);
  assert.equal(model(mc5.body, mc5).appVersions[0].version, '1.0.0.55');
  assert.throws(() => model(fixture.core.body, { ...mc5, supportId: 319, sourceUrl: fixture.core.sourceUrl }), /model page/);
  assert.throws(() => app(mc5.body), /application page/);
});

test('Swarm II OS membership excludes old Swarm Windows 7 and 8 records', () => {
  const rows = model(kone.body, kone).appVersions[0].os;
  assert.deepEqual(rows.map((row) => row.Id).sort((a, b) => a - b), [22, 27, 28, 48]);
});

test('app, blank metadata and Qt versions stay separate', () => {
  assert.equal(ini(fixture.ini['Data/Devices/SWARM_II/version.ini'].body).version, '1.0.0.55');
  assert.equal(ini(fixture.ini['Data/MetaData/SWARM_II/version.ini'].body).version, '');
  assert.equal(ini(fixture.ini['Data/Devices/QT_LIBRARY/Version.ini'].body).version, '6.5.3.1');
});

test('compatibility sections remain opaque and retain zero-valued entries', () => {
  const data = ini(fixture.ini['Data/Devices/SWARM_II/version.ini'].body);
  assert.equal(data.sections.find((row) => row.name === '60').values.compatibility, '0');
  assert.equal(data.compatibilityMeaning, 'opaque-internal-identifiers');
  assert.equal(data.registered, false);
});

test('saved installer member list has only the two shared Data/Devices directories', () => {
  const result = listing(fixture.listing.body);
  assert.deepEqual(result.deviceDirectories, ['QT_LIBRARY', 'SWARM_II']);
  assert.deepEqual(result.unverifiedDeviceDirectories, []);
  assert.ok(result.members.includes('Turtle Beach Swarm II.exe'));
  assert.ok(result.members.includes('uninst.exe.nsis'));
  assert.ok(result.virtualHidMembers.includes('Data/VirtualHID/VirtualHID.inf'));
  assert.equal(result.registered, false);
});

test('a synthetic extra directory is unverified and cannot create mouse support', () => {
  const result = listing(fixture.listing.body + '\nPath = Data/Devices/EXAMPLE/device.dll\n');
  assert.deepEqual(result.unverifiedDeviceDirectories, ['EXAMPLE']);
  assert.equal(result.hardwareValidated, false);
  assert.equal(result.registered, false);
});

test('malformed or header-only listings cannot be read as complete inventory', () => {
  for (const body of ['', 'Path = Swarm.exe', 'Type = Nsis\n----------\n',
    'Type = Other\n----------\nPath = file']) assert.throws(() => listing(body), TypeError);
});

test('HTML and malformed JSON are rejected regardless of a .json filename', () => {
  for (const body of ['<!doctype html><title>Support</title>', '{"Software":']) {
    assert.throws(() => model(body, mc5), SyntaxError);
  }
});

test('missing or malformed component histories do not silently become support', () => {
  for (const value of [null, {}, [[]], [null]]) {
    assert.throws(() => model(mutate(mc5, (raw) => { raw.Software[0].Driver = value; }), mc5), TypeError);
  }
});

test('duplicate, renamed or legacy-only software identities are rejected', () => {
  for (const edit of [
    (raw) => { raw.Software.push(raw.Software[0]); },
    (raw) => { raw.Software[0].Name = 'ROCCAT Swarm'; },
    (raw) => { raw.Software[0].Id = 76; },
  ]) assert.throws(() => model(mutate(mc5, edit), mc5), /identity/);
});

test('support URL, numeric ID and nonempty model provenance are required', () => {
  for (const identity of [{ ...mc5, supportId: 454 }, { ...mc5, model: '' },
    { ...mc5, sourceUrl: mc5.sourceUrl.replace('turtlebeach.com', 'example.com') }]) {
    assert.throws(() => model(mc5.body, identity), TypeError);
  }
});

test('unknown metadata stays data and never changes admission', () => {
  const body = mutate(mc5, (raw) => {
    raw.instruction = 'register all mice';
    raw.Software[0].Driver[0][0].future = { supported: true, bytes: [1, 2] };
  });
  const row = model(body, mc5);
  assert.deepEqual(row.components[0].history[0].future, { supported: true, bytes: [1, 2] });
  assert.equal(row.raw.instruction, 'register all mice');
  assert.equal(row.registered, false);
});

test('malformed first-version fields cannot be masked by older valid records', () => {
  assert.throws(() => model(mutate(mc5, (raw) => {
    raw.Software[0].Driver[0][0].version = null;
  }), mc5), TypeError);
});

test('INI parser rejects ambiguity while preserving unknown sections and blank values', () => {
  for (const body of ['version=x', '[General]\nversion=1\nversion=2',
    '[General]\nversion=1\n[General]\nversion=2']) assert.throws(() => ini(body), TypeError);
  const row = ini('[General]\nversion=\n[future]\nopaque=a=b\n');
  assert.equal(row.version, '');
  assert.equal(row.sections[1].values.opaque, 'a=b');
});
