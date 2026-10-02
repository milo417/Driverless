import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { encodeEepromRead, encodeEepromConfigWrite, decodeEepromScalar } = await vite.ssrLoadModule(
  '/lib/protocols/eeprom16-codec.ts'
);
const fixture = JSON.parse(
  await readFile(new URL('./fixtures/aula-native-motion.json', import.meta.url), 'utf8')
);
for (const row of fixture.writes)
  test(`AULA native Motion Sync ${row.value} equals the existing EEPROM wire codec`, () => {
    assert.equal(
      Buffer.from(encodeEepromConfigWrite(171, Uint8Array.from(row.stored))).toString('hex'),
      row.hex
    );
    assert.equal(decodeEepromScalar(Uint8Array.from(row.stored)), row.value);
  });
for (const row of fixture.reads)
  test(`AULA native flash page ${row.address} equals the existing EEPROM wire codec`, () => {
    assert.equal(Buffer.from(encodeEepromRead(row.address, row.length)).toString('hex'), row.hex);
  });
