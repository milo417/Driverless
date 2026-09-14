import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { parseCougarUixInstaller } from '../../lib/protocols/cougar-r01-uix-parser.ts';

const prefix = 'output/reviews/brand-parallel-20260912/';
const frozen = readFileSync(prefix + 'two-hour-195816/requests/cougar-r01/SOURCES.json');
const hash = input => createHash('sha256').update(input).digest('hex');
assert.equal(hash(frozen), 'ce43d8a8f9b574abc4eb70c903b495731b6f449effb2dca0a4fd12fad559e0bb');
const sources = JSON.parse(frozen);
for (const family of sources.base.desktopFamilies) {
  const source = family.extracted.find(file => file.path.endsWith('.exe'));
  const bytes = readFileSync(source.path);
  assert.equal(bytes.length, source.bytes);
  assert.equal(hash(bytes), source.sha256);
  const slug = family.model.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const independent = JSON.parse(readFileSync(prefix + `pro/cougar-r01/static/${slug}/inventory.json`));
  const parsed = parseCougarUixInstaller(bytes);
  assert.equal(parsed.overlayOffset, 1209344);
  assert.equal(parsed.records.length, 25);
  assert.equal(parsed.records.length, independent.overlayRecords.length);
  for (let i = 0; i < parsed.records.length; i++) {
    const actual = parsed.records[i];
    const expected = independent.overlayRecords[i];
    assert.equal(actual.name, expected.name);
    assert.equal(actual.archivePath, expected.archivePath);
    assert.equal(actual.version, expected.version);
    assert.equal(actual.dataOffset, expected.offset);
    assert.equal(actual.data.length, expected.bytes);
    assert.equal(hash(actual.data), expected.sha256);
  }
  console.log(JSON.stringify({ model: family.model, inputSha256: source.sha256, records: 25, matchesIndependentExtraction: true }));
}
