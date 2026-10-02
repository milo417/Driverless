import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';

// Pure codecs only: no WebHID, session, network, or physical device is opened.
const built = await build({
  stdin: {
    contents: `
  export {steelSeriesCommand} from './lib/protocols/steelseries-codec';
  export {valkyriePacket} from './lib/protocols/valkyrie-codec';
`,
    resolveDir: process.cwd()
  },
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent'
});
const codec = await import(
  `data:text/javascript;base64,${Buffer.from(built.outputFiles[0].text).toString('base64')}`
);

test('generic command builders reject non-byte values instead of Uint8Array coercion', () => {
  for (const make of [(command, args) => codec.steelSeriesCommand(command, ...args), codec.valkyriePacket]) {
    for (const command of [-1, 256, 1.5, NaN, Infinity]) assert.throws(() => make(command, []));
    for (const args of [[-1], [256], [1.5], [NaN], [undefined], new Array(1)])
      assert.throws(() => make(1, args));
    assert.deepEqual([...make(1, [0, 255]).slice(0, 3)], [1, 0, 255]);
  }
  assert.throws(() => codec.steelSeriesCommand(1, ...new Array(32).fill(0)));
  assert.throws(() => codec.valkyriePacket(1, new Array(7).fill(0)));
});
