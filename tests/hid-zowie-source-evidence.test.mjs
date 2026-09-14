import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { loadEvidenceModule } from './helpers/zowie-swarm2-load-module.mjs';

const { readZowieSupportSnapshot: decode, acceptZowieMetadataRefresh: refresh,
  zowieDwManualReference: manual } = await loadEvidenceModule('../../lib/protocols/zowie-source-evidence.ts');
const { records } = JSON.parse(await readFile(new URL('./fixtures/zowie-support-r01.json', import.meta.url), 'utf8'));
const good = records.filter((row) => row.httpStatus === 200);
const ec2 = good.find((row) => row.model === 'EC2-DW');
const failed = records.find((row) => row.httpStatus === 401);
const sha = (body) => createHash('sha256').update(body).digest('hex');
const changed = (row, edit) => {
  const value = JSON.parse(row.body);
  edit(value);
  const body = JSON.stringify(value);
  return { ...row, body, sha256: sha(body) };
};

test('all 44 source bodies retain their original SHA-256', () => {
  assert.equal(records.length, 44);
  for (const row of records) assert.equal(sha(row.body), row.sha256, row.path);
});

test('43 historical model snapshots stay unregistered and historical', () => {
  assert.equal(good.length, 43);
  assert.equal(new Set(good.map((row) => row.model)).size, 43);
  for (const row of good) {
    const result = decode(row);
    assert.equal(result.model, row.model);
    assert.equal(result.source.acquiredAt, row.acquiredAt);
    assert.ok(result.source.acquiredAt.startsWith('2026-09-11'));
    assert.equal(result.evidenceKind, 'retained-public-metadata');
    assert.equal(result.hostConfiguration, 'unproven');
    assert.equal(result.registered, false);
    assert.equal(result.hardwareValidated, false);
  }
});

test('URL encoding preserves plus signs and spaces in model identity', () => {
  const plus = decode(good.find((row) => row.model === 'FK1+-B'));
  assert.equal(plus.encodedModel, 'FK1%2B-B');
  assert.equal(decode(good.find((row) => row.model === 'FK1+-B V2')).model, 'FK1+-B V2');
});

test('firmware PDFs and update packages remain separate document roles', () => {
  const result = decode(ec2);
  assert.equal(result.entries.filter((entry) => entry.role === 'firmware-document').length, 1);
  assert.equal(result.entries.filter((entry) => entry.role === 'firmware-update-tool').length, 1);
  assert.equal(result.entries.filter((entry) => entry.role === 'user-manual').length, 1);
  assert.equal(result.entries.filter((entry) => entry.role === 'other-document').length, 2);
});

test('only the seven recorded DW identities reference the update package', () => {
  const actual = good.map(decode).filter((item) => item.entries.some((entry) => entry.role === 'firmware-update-tool'));
  assert.deepEqual(actual.map((item) => item.model).sort(),
    ['EC1-DW', 'EC2-DW', 'EC3-DW', 'FK2-DW', 'S2-DW', 'U2-DW', 'ZA13-DW']);
});

test('FK1-DW and ZA12-DW manual relationships do not imply updater coverage', () => {
  for (const model of ['FK1-DW', 'ZA12-DW']) {
    const result = decode(good.find((row) => row.model === model));
    assert.ok(result.entries.some((entry) => entry.role === 'user-manual'));
    assert.ok(result.entries.every((entry) => entry.role !== 'firmware-update-tool'));
  }
});

test('actual HTTP 401 body is rejected before JSON parsing', () => {
  assert.ok(failed.body.includes('401'));
  assert.throws(() => decode(failed), /HTTP 401/);
});

test('failed refresh preserves the full last snapshot and original acquisition time', () => {
  const previous = decode(ec2);
  const before = JSON.stringify(previous);
  const result = refresh(previous, failed);
  assert.equal(result.outcome, 'rejected-metadata');
  assert.strictEqual(result.snapshot, previous);
  assert.equal(JSON.stringify(previous), before);
  assert.equal(result.snapshot.source.acquiredAt, ec2.acquiredAt);
});

test('malformed JSON cannot publish a partial refresh', () => {
  const previous = decode(ec2);
  const result = refresh(previous, { ...ec2, body: '{"status":200' });
  assert.equal(result.outcome, 'rejected-metadata');
  assert.strictEqual(result.snapshot, previous);
});

test('successful HTTP status cannot override an unsuccessful API body', () => {
  assert.throws(() => decode(changed(ec2, (raw) => { raw.status = 401; })), /Unsuccessful/);
});

test('empty detail is a retained empty result; missing detail is invalid', () => {
  const empty = good.find((row) => row.model === 'S1-B V2');
  assert.deepEqual(decode(empty).entries, []);
  assert.throws(() => decode(changed(ec2, (raw) => { delete raw.response.list.detail; })), /detail/);
});

test('response models must match the source identity even with a shared download URL', () => {
  assert.ok(decode(ec2).entries[0].url.includes('/EC1-DW/'));
  assert.throws(() => decode(changed(ec2, (raw) => {
    raw.response.list.detail[0].Model = 'EC1-DW';
  })), /model mismatch/);
});

test('unexpected source host, path and slash-encoded model are rejected', () => {
  for (const sourceUrl of [ec2.sourceUrl.replace('zowie.benq.com', 'example.com'),
    ec2.sourceUrl.replace('/getFiles/', '/other/'), ec2.sourceUrl.replace('EC2-DW', 'EC2%2FDW')]) {
    assert.throws(() => decode({ ...ec2, sourceUrl }), TypeError);
  }
});

test('source provenance must include a timestamp and SHA-shaped identifier', () => {
  assert.throws(() => decode({ ...ec2, acquiredAt: 'unknown' }), /identity/);
  assert.throws(() => decode({ ...ec2, sha256: 'not-a-hash' }), /identity/);
});

test('older or different-identity refreshes leave prior evidence intact', () => {
  const previous = decode(ec2);
  for (const input of [{ ...ec2, acquiredAt: '2025-01-01T00:00:00Z' },
    good.find((row) => row.model === 'EC1-DW')]) {
    assert.equal(refresh(previous, input).outcome, 'rejected-metadata');
    assert.strictEqual(refresh(previous, input).snapshot, previous);
  }
});

test('metadata recovery after failure keeps unknown fields without admitting HID', () => {
  const previous = decode(ec2);
  const rejected = refresh(previous, failed);
  const candidate = changed(ec2, (raw) => { raw.future = { supported: true, opaque: [1, 2, 3] }; });
  candidate.acquiredAt = '2026-09-12T11:00:00Z';
  const result = refresh(rejected.snapshot, candidate);
  assert.equal(result.outcome, 'accepted-metadata');
  assert.deepEqual(result.snapshot.raw.future, { supported: true, opaque: [1, 2, 3] });
  assert.equal(result.snapshot.registered, false);
  assert.equal(previous.raw.future, undefined);
});

test('manual lookup requires exact -D identity and a documented connection', () => {
  for (const model of ['FK1-DW-D', 'FK2-DW-D', 'ZA12-DW-D', 'ZA13-DW-D', 'S2-DW-D',
    'U2-DW-D', 'EC1-DW-D', 'EC2-DW-D', 'EC3-DW-D']) assert.ok(manual(model, 'usb-wired'));
  for (const model of ['EC2-DW', 'U2', 'EC2-CW', 'EC2-DW-D-other']) assert.equal(manual(model, 'usb-wired'), null);
  assert.equal(manual('EC2-DW-D', 'bluetooth'), null);
});

test('4K polling choices stay isolated to the enhanced receiver reference', () => {
  assert.deepEqual(manual('EC2-DW-D', 'enhanced-4k-receiver').pollingChoicesHz, [125, 500, 1000, 2000, 4000]);
  for (const connection of ['usb-wired', 'usb-receiver']) {
    assert.deepEqual(manual('EC2-DW-D', connection).pollingChoicesHz, [125, 500, 1000]);
  }
});

test('manual defaults never become device state and returned arrays are isolated', () => {
  const reference = manual('EC2-DW-D', 'usb-wired');
  assert.equal(reference.currentDeviceState, null);
  assert.equal(reference.performanceMode, 'firmware-dependent');
  assert.equal(reference.registered, false);
  reference.dpiChoices.push(6400);
  assert.deepEqual(manual('EC2-DW-D', 'usb-wired').dpiChoices, [400, 800, 1000, 1200, 1600, 3200]);
});
