import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { DarmosharkBatchDevice } from './helpers/darmoshark-batch-device.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { createDarmosharkSession } = await vite.ssrLoadModule('/lib/protocols/darmoshark-session.ts');

for (const variant of ['dms', 'dms_v2'])
  for (const degraded of variant === 'dms_v2' ? [false, true] : [false])
    for (const [charge, charging] of (variant === 'dms'
      ? [false, true, false, true]
      : [false, true, false, false]
    ).entries())
      test(`${variant} charge ${charge}${degraded ? ' degraded' : ''}: connect and refresh publish charging`, async () => {
        const device = new DarmosharkBatchDevice(0x072d, variant),
          session = createDarmosharkSession(device, { timeoutMs: 200, hidApi: new EventTarget() });
        device.onReply = (reply, request) => {
          if (request[0] === 1 && request[3] === 1) reply[variant === 'dms' ? 5 : 10] = charge;
          return reply;
        };
        if (degraded) device.current.sensor[4] = 255;
        const banks = structuredClone(device.banks);
        try {
          const connected = await session.connect();
          for (const state of [connected, await session.read()]) {
            assert.equal(state.telemetry.charging, charging);
            assert.equal(state.telemetry.batteryPercent, 72);
            assert.equal(state.protocolVersion, variant);
            assert.equal(state.settingsTarget, `${variant}:profile:2`);
            assert.equal(state.hardwareVerified, false);
            assert.equal(state.writeMode, degraded ? 'read-only' : 'experimental-device');
            assert.deepEqual(state, connected);
          }
          assert.deepEqual(device.banks, banks);
          assert.ok(
            device.sends.every(request =>
              ['1:1', '4:1', '4:3', '3:3', '7:1', '0:0'].includes(`${request[0]}:${request[3]}`)
            )
          );
        } finally {
          await session.disconnect();
        }
      });

for (const variant of ['dms', 'dms_v2'])
  test(`${variant}: refresh observes charging transitions 1→0→1`, async () => {
    const device = new DarmosharkBatchDevice(0x072d, variant),
      session = createDarmosharkSession(device, { timeoutMs: 200, hidApi: new EventTarget() });
    let charge = 1;
    device.onReply = (reply, request) => {
      if (request[0] === 1 && request[3] === 1) reply[variant === 'dms' ? 5 : 10] = charge;
      return reply;
    };
    try {
      const connected = await session.connect();
      assert.equal(connected.telemetry.charging, true);
      let previousRead;
      for (charge of [0, 1]) {
        const start = device.sends.length,
          state = await session.read(),
          requests = device.sends.slice(start);
        assert.equal(state.telemetry.charging, charge === 1);
        assert.deepEqual(state, {
          ...connected,
          telemetry: { ...connected.telemetry, charging: charge === 1 }
        });
        if (previousRead) assert.deepEqual(requests, previousRead);
        previousRead = requests;
      }
    } finally {
      await session.disconnect();
    }
  });
