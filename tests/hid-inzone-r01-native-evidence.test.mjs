import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { codec, profile } from './helpers/inzone-r01-load.mjs';

const proof = JSON.parse(await fs.readFile(new URL('./fixtures/inzone-r01-native-proof.json', import.meta.url), 'utf8'));

test('desktop evidence is identified separately from web and hardware evidence', () => {
  assert.equal(proof.kind, 'static-IL-evidence-not-device-capture');
  assert.equal(proof.assembly_sha256, '77082a578f25b2ef6722e256fd7f53de0d69678a8c852a7aaf4e8f569c542a5f');
  assert.equal(proof.web_source_sha256, codec.INZONE_R01_SOURCE);
  assert.equal(proof.proofs.length, 7);
  assert.ok(proof.proofs.every(item => item.assembly_file_offsets.length > 0 && item.il_sha256.length === 64));
});

for (const item of proof.independent_vectors) {
  test(`native IL independently corroborates DPI ${item.dpi}`, () => {
    const request = codec.previewRequests(1, { dpi: item.dpi })[0];
    assert.deepEqual(Array.from(request.slice(0, 4)), [0x20, 7, 0x10, 2]);
    assert.deepEqual(Array.from(request.slice(4, 6)), item.code_le);
    const payload = Uint8Array.of(1, 0, 0, ...item.code_le, 0, 0, 0, 0, 0);
    assert.equal(codec.decodeSettings(payload).value.dpi, item.dpi);
  });
}

test('desktop combined 0x5020 save command agrees with offline packet index', () => {
  const observation = proof.proofs.find(item => item.id === 'save-command');
  assert.equal(observation.pattern_hex, '036fb50f00062020500000fe012a');
  const request = profile.saveProfileRequests(4, { settings: Uint8Array.of(0, 0, 0, 1, 0, 0, 0, 0, 0, 0) })[0];
  assert.equal(request[0] | request[1] << 8, 0x5020);
  assert.equal(request[2], 0x40);
  assert.equal(request[3], 10);
});

test('desktop device-info length proof agrees with strict offline length handling', () => {
  assert.equal(proof.proofs.find(item => item.id === 'device-info-length').pattern_hex, '0320a000000033031f122a052a');
  assert.throws(() => codec.decodeDeviceInfo(new Uint8Array(17)), error => error.code === 'LENGTH');
  assert.throws(() => codec.decodeDeviceInfo(new Uint8Array(19)), error => error.code === 'LENGTH');
});
