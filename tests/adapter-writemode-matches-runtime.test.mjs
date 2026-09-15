import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';

const vite = await createServer({root:fileURLToPath(new URL('..', import.meta.url)), configFile:false, appType:'custom', optimizeDeps:{noDiscovery:true, include:[]}, server:{middlewareMode:true, hmr:false}});
after(() => vite.close());
const {ADAPTER_CANDIDATES} = await vite.ssrLoadModule('/lib/protocols/adapter-metadata.ts');

// The catalog page derives "Supported" from the declared writeMode, while the runtime
// decides what a device can actually do. When the two disagree the page over-promises:
// it advertises writes the session will refuse. lib/protocols/runtime.ts:109 and :110
// return writeMode:'read-only' for these two adapters unconditionally, so their catalog
// rows must say the same. Only the three HIDPP_MODELS rows (runtime.ts:115, `known`)
// are 'experimental-volatile'.
const RUNTIME_READ_ONLY = new Set(['logitech-hidpp20-receiver', 'logitech-hidpp20-discovered']);

test('HID++ catalog rows do not advertise writes the runtime refuses', () => {
  const offenders = ADAPTER_CANDIDATES
    .filter(row => RUNTIME_READ_ONLY.has(row.adapterId) && row.writeMode !== 'read-only')
    .map(row => `${row.adapterId} ${row.vendorId.toString(16)}:${row.productId.toString(16)} declares ${row.writeMode}, runtime.ts returns read-only`);
  assert.deepEqual(offenders, [], offenders.join('\n'));
});

test('the three wired HID++ models stay the only volatile-writable Logitech rows', () => {
  const volatileRows = ADAPTER_CANDIDATES.filter(row => row.adapterId.startsWith('logitech-') && row.writeMode === 'experimental-volatile');
  assert.deepEqual(volatileRows.map(row => row.adapterId), ['logitech-hidpp20-wired', 'logitech-hidpp20-wired', 'logitech-hidpp20-wired']);
});
