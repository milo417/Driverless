import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { buildSync } from 'esbuild';
import { nativeCandidatesHeader } from '../native/build.mjs';

const { outputFiles } = buildSync({
  entryPoints: ['native/razer-descriptor.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node'
});
const { parseNativeRazerDescriptor: parse, admitNativeRazerDescriptor: admit } = await import(
  `data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`
);
const bytes = (...parts) =>
  Uint8Array.from(parts.flatMap(part => (typeof part === 'number' ? [part] : Array.from(part))));
const mouse = [0x05, 1, 0x09, 2, 0xa1, 1];
const feature = [0x75, 8, 0x95, 90, 0xb1, 2];
const descriptor = bytes(mouse, feature, 0xc0);

test('both canonical native candidates admit a synthetic Feature0 declaration', () => {
  for (const pid of [0x0099, 0x00cb]) {
    const collections = admit(0x1532, pid, descriptor);
    assert.deepEqual(collections, [
      {
        usagePage: 1,
        usage: 2,
        children: [],
        inputReports: [],
        outputReports: [],
        featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] }]
      }
    ]);
  }
  for (const [vid, pid] of [
    [0x1532, 0x00aa],
    [0x24ae, 0x0099],
    [0x1532, 0x00e5]
  ])
    assert.throws(() => admit(vid, pid, descriptor));
});

const captured = JSON.parse(
  await readFile(new URL('./fixtures/razer-basilisk-v3-captured-descriptors.json', import.meta.url), 'utf8')
);

test('published Basilisk V3 report descriptor fixture preserves all four complete response payloads', () => {
  assert.equal(captured.device.vendorId, 0x1532);
  assert.equal(captured.device.productId, 0x0099);
  assert.equal(captured.device.bcdDevice, '0x0200');
  assert.equal(captured.device.vendorFirmwareVersion, null);
  assert.equal(
    captured.provenance.archiveSha256,
    '96c472e36f8a18c844b694585a8c55c49c8eeee7c3490206e84136ff175d66f6'
  );
  assert.equal(
    captured.provenance.captureSha256,
    'f34ba8a59b47b2b8cb3235798096d253504916c23ddec694b25b683954c1f7d7'
  );
  assert.deepEqual(captured.provenance.deviceIdentityPackets, [25, 26]);
  assert.deepEqual(captured.provenance.configurationPackets, [29, 30]);
  assert.equal(captured.provenance.configurationByteLength, 109);
  assert.deepEqual(
    captured.interfaces.map(entry => [
      entry.interfaceNumber,
      entry.requestPacket,
      entry.responsePacket,
      entry.requestedLength,
      entry.byteLength
    ]),
    [
      [0, 55, 56, 143, 79],
      [1, 61, 62, 223, 159],
      [2, 67, 68, 125, 61],
      [3, 73, 74, 86, 22]
    ]
  );
  for (const entry of captured.interfaces) {
    assert.match(entry.hex, /^[a-f0-9]+$/);
    const raw = Buffer.from(entry.hex, 'hex');
    assert.equal(raw.length, entry.byteLength);
    assert.equal(raw.length, entry.configurationDescriptorLength);
    assert.equal(createHash('sha256').update(raw).digest('hex'), entry.sha256);
  }
});

test('unchanged production admission accepts captured Basilisk V3 interface 3 and refuses interfaces 0, 1 and 2', () => {
  for (const entry of captured.interfaces) {
    const raw = Uint8Array.from(Buffer.from(entry.hex, 'hex'));
    if (entry.interfaceNumber !== 3) {
      assert.throws(() => admit(captured.device.vendorId, captured.device.productId, raw));
      continue;
    }
    assert.deepEqual(admit(captured.device.vendorId, captured.device.productId, raw), [
      {
        usagePage: 0x0c,
        usage: 0x01,
        children: [],
        inputReports: [],
        outputReports: [],
        featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90 }] }]
      }
    ]);
  }
});

test('allowlist generated deterministically from canonical native facts', () => {
  const header = nativeCandidatesHeader();
  assert.equal(header, nativeCandidatesHeader());
  assert.deepEqual(
    [...header.matchAll(/\{(\d+), (\d+), (\d+), (\d+), (\d+), (\d+)\}/g)].map(m => m.slice(1).map(Number)),
    [
      [0x1532, 0x0099, 1, 3, 0, 90],
      [0x1532, 0x00cb, 1, 3, 0, 90]
    ]
  );
});

test('preserves inherited globals, PUSH/POP, multiple items in one report, and input children', () => {
  const parsed = parse(
    bytes(
      mouse,
      0x75,
      8,
      0x95,
      45,
      0xb1,
      2,
      0xa4,
      0x75,
      1,
      0x95,
      3,
      0x05,
      9,
      0x09,
      1,
      0xa1,
      0,
      0x81,
      2,
      0xc0,
      0xb4,
      0xb1,
      2,
      0xc0
    )
  );
  assert.deepEqual(parsed[0].featureReports[0].items, [
    { reportSize: 8, reportCount: 45 },
    { reportSize: 8, reportCount: 45 }
  ]);
  assert.equal(parsed[0].children[0].usagePage, 9);
  assert.deepEqual(parsed[0].children[0].inputReports[0].items, [{ reportSize: 1, reportCount: 3 }]);
});

test('accepted configuration usage declarations include extended usage and local range', () => {
  for (const usage of [
    [0x06, 0, 0xff, 0x09, 1],
    [0x05, 12, 0x19, 1, 0x29, 1],
    [0x0b, 2, 0, 1, 0]
  ])
    assert.equal(parse(bytes(usage, 0xa1, 1, feature, 0xc0)).length, 1);
});

const refusals = {
  empty: [],
  ambiguous_collection: [0x05, 1, 0x09, 2, 0x09, 6, 0xa1, 1, ...feature, 0xc0],
  collection_range: [0x05, 1, 0x19, 2, 0x29, 6, 0xa1, 1, ...feature, 0xc0],
  collection_usage_and_range: [0x05, 1, 0x09, 2, 0x19, 2, 0x29, 2, 0xa1, 1, ...feature, 0xc0],
  reserved_feature_flags: [...mouse, 0x75, 8, 0x95, 90, 0xb2, 0, 2, 0xc0],
  reserved_input_flags: [...mouse, ...feature, 0x81, 0x80, 0xc0],
  no_feature: [...mouse, 0xc0],
  short_report: [...mouse, 0x75, 8, 0x95, 89, 0xb1, 2, 0xc0],
  long_report: [...mouse, 0x75, 8, 0x95, 91, 0xb1, 2, 0xc0],
  zero_size: [...mouse, 0x75, 0, 0x95, 90, 0xb1, 2, 0xc0],
  zero_count: [...mouse, 0x75, 8, 0x95, 0, 0xb1, 2, 0xc0],
  count_overflow: [...mouse, 0x75, 8, 0x97, 255, 255, 255, 255, 0xb1, 2, 0xc0],
  size_overflow: [...mouse, 0x77, 255, 255, 255, 255, 0x95, 90, 0xb1, 2, 0xc0],
  report_id_zero: [...mouse, 0x85, 0, ...feature, 0xc0],
  report_id_long: [...mouse, 0x86, 1, 1, ...feature, 0xc0],
  numbered_only: [...mouse, 0x85, 1, ...feature, 0xc0],
  numbered_push_pop: [...mouse, 0xa4, 0x85, 1, 0x75, 8, 0x95, 1, 0x81, 2, 0xb4, ...feature, 0xc0],
  mixed_numbered: [...mouse, ...feature, 0x85, 1, 0x81, 2, 0xc0],
  long_item: [...mouse, 0xfe, 0, 0, ...feature, 0xc0],
  unknown_main: [...mouse, 0xd1, 1, ...feature, 0xc0],
  unknown_global: [...mouse, 0xc5, 1, ...feature, 0xc0],
  unknown_local: [...mouse, 0x39, 1, ...feature, 0xc0],
  reserved_type: [...mouse, 0x0d, 1, ...feature, 0xc0],
  delimiter: [...mouse, 0xa9, 1, ...feature, 0xc0],
  truncated: [...mouse, ...feature, 0x77, 0],
  unclosed: [...mouse, ...feature],
  extra_end: [...mouse, ...feature, 0xc0, 0xc0],
  pop_underflow: [...mouse, 0xb4, ...feature, 0xc0],
  unbalanced_push: [...mouse, 0xa4, ...feature, 0xc0],
  push_overflow: [...mouse, ...Array(9).fill(0xa4), ...feature, 0xc0],
  local_does_not_leak: [...mouse, ...feature, 0xa1, 0, 0xc0, 0xc0],
  range_incomplete: [...mouse, 0x19, 1, ...feature, 0xc0],
  range_inverted: [...mouse, 0x19, 2, 0x29, 1, ...feature, 0xc0],
  feature_outside: [...feature],
  nested_feature: [...mouse, 0x09, 2, 0xa1, 0, ...feature, 0xc0, 0xc0],
  duplicate_full: [...mouse, ...feature, 0xc0, ...mouse, ...feature, 0xc0],
  split_collection: [...mouse, 0x75, 8, 0x95, 45, 0xb1, 2, 0xc0, ...mouse, 0xb1, 2, 0xc0],
  protected_keyboard: [0x05, 1, 0x09, 6, 0xa1, 1, ...feature, 0xc0],
  protected_keypad: [0x05, 1, 0x09, 7, 0xa1, 1, ...feature, 0xc0],
  protected_key_page: [0x05, 7, 0x09, 1, 0xa1, 1, ...feature, 0xc0],
  protected_system: [0x05, 1, 0x09, 0x80, 0xa1, 1, ...feature, 0xc0],
  protected_security: [0x06, 0xd0, 0xf1, 0x09, 1, 0xa1, 1, ...feature, 0xc0],
  protected_ancestor: [0x05, 1, 0x09, 6, 0xa1, 1, ...mouse, ...feature, 0xc0, 0xc0],
  unaccepted_usage: [0x05, 2, 0x09, 1, 0xa1, 1, ...feature, 0xc0]
};
for (const [name, raw] of Object.entries(refusals))
  test(`refuses ${name}`, () => assert.throws(() => parse(bytes(raw))));

test('bounded descriptor length, item count, collection count and depth', () => {
  assert.throws(() => parse(new Uint8Array(4096)));
  assert.throws(() => parse(new Uint8Array(4097)));
  assert.throws(() => parse(bytes(mouse, Array(1030).fill([0xa4, 0xb4]).flat(), feature, 0xc0)));
  assert.throws(() =>
    parse(bytes(mouse, Array(8).fill([0x09, 2, 0xa1, 0]).flat(), feature, Array(9).fill(0xc0)))
  );
  assert.throws(() =>
    parse(
      bytes(
        descriptor,
        Array(64)
          .fill([...mouse, 0xc0])
          .flat()
      )
    )
  );
  // 4095 complete bytes can be parsed; a full 4096 buffer cannot prove completeness.
  const padding = Array(1360).fill([0x26, 0xff, 0]).flat();
  assert.equal(parse(bytes(mouse, padding, 0x15, 0, feature, 0xc0)).length, 1);
});
