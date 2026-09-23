import test from 'node:test';
import assert from 'node:assert/strict';
import { countProductFacts, END_MARKER, expectedReadme, renderFactsBlock, replaceFactsBlock, START_MARKER, usbIdentity } from '../scripts/product-facts.mjs';

const row = (vendorId, productId, adapterId, writeMode = 'experimental-device') => ({vendorId, productId, adapterId, writeMode});

function fixture() {
  return {
    drivers:[
      {id:'alpha', adapterIds:['alpha-config', 'alpha-readonly']},
      {id:'beta', adapterIds:['beta-config']},
    ],
    candidates:[
      row(0x1234, 0x0001, 'alpha-config'),
      row(0x1234, 0x0001, 'alpha-config'),
      row(0x1234, 0x0002, 'alpha-readonly', 'read-only'),
      row(0x1234, 0x0003, 'alpha-readonly', 'read-only'),
      row(0x1234, 0x0003, 'alpha-config', 'experimental-volatile'),
      row(0xabcd, 0x00ff, 'beta-config'),
    ],
    catalogs:[{records:[{}, {}]}, {records:[{}]}],
  };
}

test('README product facts match the counts derived from code', async () => {
  const {facts, stale} = await expectedReadme();
  assert.equal(stale, false, 'Run node scripts/product-facts.mjs and commit README.md');
  assert.ok(facts.mouseDrivers > 0 && facts.usbCandidates > 0 && facts.catalogRecords > 0);
  assert.equal(facts.drivers.length, facts.mouseDrivers);
});

test('counts treat a repeated VID:PID as one identity', () => {
  const facts = countProductFacts(fixture());
  assert.equal(facts.mouseDrivers, 2);
  assert.equal(facts.adapters, 3);
  assert.equal(facts.usbCandidates, 4);
  assert.equal(facts.catalogRecords, 3);
  assert.deepEqual(facts.drivers.map(driver => [driver.id, driver.usbCandidates]), [['alpha', 3], ['beta', 1]]);
});

test('an identity is read-only only when no adapter row for it can write', () => {
  const facts = countProductFacts(fixture());
  assert.equal(facts.writableUsbCandidates, 3);
  assert.equal(facts.readOnlyUsbCandidates, 1);
});

test('USB identities are lower-case four-digit hex pairs', () => {
  assert.equal(usbIdentity({vendorId:0x46d, productId:0xC09D}), '046d:c09d');
});

test('the block is replaced between its markers and nowhere else', () => {
  const block = renderFactsBlock(countProductFacts(fixture()));
  const readme = `# Title\n\nBefore.\n\n${START_MARKER}\nold table\n${END_MARKER}\n\nAfter.\n`;
  const updated = replaceFactsBlock(readme, block);
  assert.equal(updated, `# Title\n\nBefore.\n\n${block}\n\nAfter.\n`);
  assert.equal(replaceFactsBlock(updated, block), updated);
  assert.match(block, /\| 已注册的鼠标驱动 \| 2 \|/);
  assert.match(block, /\| `alpha` \| `alpha-config`, `alpha-readonly` \| 3 \|/);
});

test('missing, reversed or repeated markers are rejected', () => {
  const block = `${START_MARKER}\n${END_MARKER}`;
  assert.throws(() => replaceFactsBlock('no markers', block), /product-facts:start/);
  assert.throws(() => replaceFactsBlock(`${END_MARKER}\n${START_MARKER}`, block), /exactly one/);
  assert.throws(() => replaceFactsBlock(`${START_MARKER}${END_MARKER}${START_MARKER}${END_MARKER}`, block), /exactly one/);
});
