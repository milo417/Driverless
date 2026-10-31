import assert from 'node:assert/strict';
import test, {after} from 'node:test';
import {fileURLToPath} from 'node:url';
import {createServer} from 'vite';
import {AulaMemoryDevice} from './helpers/aula-memory-device.mjs';
import {DarmosharkBatchDevice} from './helpers/darmoshark-batch-device.mjs';
import {PwnageMemoryDevice} from './helpers/pwnage-memory-device.mjs';
import {ScyroxTelemetryDevice} from './helpers/scyrox-telemetry-device.mjs';
import {PublicationRapooDevice, PublicationGloriousDevice} from './helpers/publication-wave4-devices.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({root, configFile: false, envDir: false, appType: 'custom', optimizeDeps: {noDiscovery: true, include: []}, server: {middlewareMode: true, hmr: false, ws: false, watch: null}});
after(() => vite.close());
const yes = {confirm: true};
const rows = [
  ['aula', 'createAulaSession', AulaMemoryDevice, (s, state, changed) => s.setMotionSync(changed ? !state.motionSync.current : state.motionSync.current, yes)],
  ['rapoo', 'createRapooSession', PublicationRapooDevice, (s, state, changed) => s.setPollingRate(changed ? 500 : state.pollingRate.current, yes)],
  ['darmoshark', 'createDarmosharkSession', DarmosharkBatchDevice, (s, state, changed) => s.setDpi(changed ? 1250 : state.dpi.current, yes)],
  ['pwnage', 'createPwnageSession', PwnageMemoryDevice, (s, state, changed) => s.setMotionSync(changed ? !state.motionSync.current : state.motionSync.current, yes)],
  ['scyrox', 'createScyroxSession', ScyroxTelemetryDevice, (s, state, changed) => s.setMotionSync(changed ? !state.motionSync.current : state.motionSync.current, yes)],
  ['glorious', 'createGloriousSession', PublicationGloriousDevice, (s, state, changed) => s.setPollingRate(changed ? 500 : state.pollingRate.current, yes)],
];
const runtimes = await Promise.all(rows.map(([family]) => vite.ssrLoadModule(`/lib/protocols/${family}-session.ts`)));
for (const [index, [family, factory, Device, edit]] of rows.entries()) {
  const runtime = runtimes[index];
  for (const operation of ['connect', 'read', 'write', 'no-op']) test(`${family} ${operation}: synchronous publication cancellation rejects and leaves one closed owner`, async () => {
    const device = new Device(), metrics = {io: 0, closes: 0, disconnects: 0, published: 0, cancelledAt: 0};
    const mutations = () => family === 'darmoshark' ? device.settingsWrites().length + device.saves().length
      : family === 'glorious' ? device.sends.filter(row => row.id === 4).length : device.writes().length;
    for (const method of ['sendReport', 'sendFeatureReport', 'receiveFeatureReport']) if (typeof device[method] === 'function') {
      const original = device[method].bind(device); device[method] = (...args) => { metrics.io++; return original(...args); };
    }
    const close = device.close.bind(device); device.close = (...args) => { metrics.closes++; return close(...args); };
    const session = runtime[factory](device, {confirmRead: true, timeoutMs: 200, settleMs: 0});
    session.addEventListener('disconnect', () => metrics.disconnects++);
    let state;
    try {
      if (operation !== 'connect') state = await session.connect();
      const writesBefore = mutations();
      session.addEventListener('statechange', () => { metrics.published++; metrics.cancelledAt = metrics.io; session.cancel(); });
      const pending = operation === 'connect' ? session.connect() : operation === 'read' ? session.read() : edit(session, state, operation === 'write');
      await assert.rejects(pending, /cancel/i);
      assert.equal(metrics.published, 1); assert.equal(metrics.disconnects, 1);
      assert.equal(metrics.io, metrics.cancelledAt, 'No protocol I/O may follow publication cancellation');
      if (operation === 'write') assert.ok(mutations() > writesBefore, 'Changed edit must exercise a real SET path');
      else assert.equal(mutations(), writesBefore, 'Connect, read and same-value no-op must not issue a setting write');
      const stoppedAt = metrics.io;
      await assert.rejects(session.read(), /cancel/i);
      await assert.rejects(session.connect(), /cancel/i);
      if (state) await assert.rejects(edit(session, state, true));
      session.cancel(); await session.disconnect(); await session.disconnect();
      assert.equal(metrics.io, stoppedAt, 'Terminal session must perform no further HID I/O');
      assert.equal(metrics.published, 1); assert.equal(metrics.disconnects, 1); assert.equal(metrics.closes, 1); assert.equal(device.opened, false);
    } finally { await session.disconnect(); }
  });
}
