import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { createAliasedTestServer } from './helpers/vite.mjs';
import { isNativeState, isWriteResult, isWriteFrame } from '../shared/native-bridge-protocol.mjs';

const vite = await createAliasedTestServer(import.meta.url);
after(() => vite.close());
const { MouseBridgeConnection } = await vite.ssrLoadModule('/lib/native/mouse-bridge.ts');
const { createRazerSession } = await vite.ssrLoadModule('/lib/protocols/razer-session.ts');
const { DeviceError, deviceErrorData } = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');

// Export only these actual private functions in the test's in-memory copy.
// import.meta.url remains the real controller URL so its CLI guard stays false.
const controllerUrl = new URL('../native/controller.mjs', import.meta.url);
assert.notEqual(process.argv[1], fileURLToPath(controllerUrl));
const controllerSource = await readFile(controllerUrl, 'utf8');
assert.match(controllerSource, /function validRequestBody\(route, body\)/);
assert.match(controllerSource, /function dispatchWrite\(session, body, runtime\)/);
const compiled = await build({
  stdin: {
    contents: controllerSource + '\nexport { validRequestBody, dispatchWrite };',
    resolveDir: fileURLToPath(new URL('../native/', import.meta.url))
  },
  define: { 'import.meta.url': JSON.stringify(controllerUrl.href) },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm'
});
const { validRequestBody, dispatchWrite } = await import(
  `data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`
);

// Independent literal Feature0 device, no production encoder/checksum helper.
class Device extends EventTarget {
  vendorId = 0x1532;
  opened = false;
  smartReel = 0;
  brightness = 127;
  sends = [];
  collections = [
    {
      usagePage: 12,
      usage: 1,
      children: [],
      inputReports: [],
      outputReports: [],
      featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90, usages: [0xff000002] }] }]
    }
  ];
  constructor(productId, ignored) {
    super();
    this.productId = productId;
    this.ignored = ignored;
  }
  async open() {
    this.opened = true;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport(id, bytes) {
    assert.equal(id, 0);
    assert.equal(this.opened, true);
    this.sends.push(Uint8Array.from(bytes));
  }
  async receiveFeatureReport(id) {
    assert.equal(id, 0);
    const q = this.sends.at(-1),
      r = q.slice();
    r[0] = 2;
    r.fill(0, 8, 88);
    const key = `${q[6]}:${q[7]}`;
    if (key === '0:129') r.set([1, 12], 8);
    else if (key === '4:133') r.set([1, 6, 64, 6, 64, 0, 0], 8);
    else if (key === '0:133') r[8] = 1;
    else if (key === '4:134') r.set([1, 2, 2, 1, 1, 144, 3, 32, 0, 0, 2, 6, 64, 6, 64, 0, 0], 8);
    else if (key === '15:132') r.set([0xab, 0xcd, this.brightness], 8);
    else if (key === '2:151') r.set([0xab, this.smartReel], 8);
    else if (key === '2:23') {
      if (!this.ignored) this.smartReel = q[9];
      r.set([0xab, 0xcd], 8);
    } else assert.fail(`Unexpected integration command ${key}`);
    r[88] = r.subarray(2, 88).reduce((a, b) => a ^ b, 0);
    return new DataView(r.buffer);
  }
}
const json = data => new Response(JSON.stringify(data), { headers: { 'Content-Type': 'application/json' } });
const expiresAt = () => new Date(Date.now() + 60_000).toISOString();

test('pure Smart Reel contract joins client, actual controller functions, session and NDJSON result', async t => {
  for (const productId of [0x99, 0xcb])
    for (const ignored of [false, true]) {
      const device = new Device(productId, ignored),
        actual = createRazerSession(device, { timeoutMs: 200, hidApi: new EventTarget() }),
        generation = '3'.repeat(32),
        candidateId = '1'.repeat(32),
        selectionId = '2'.repeat(32);
      t.after(() => actual.disconnect());
      const candidate = {
        id: candidateId,
        vendorId: 0x1532,
        productId,
        busType: 1,
        interfaceNumber: 3,
        usagePage: 0xff00,
        usage: 1,
        releaseNumber: 256
      };
      const selection = {
        selectionId,
        snapshot: {
          vendorId: 0x1532,
          productId,
          productName: 'Synthetic Basilisk',
          collections: [
            {
              path: '0',
              usagePage: 0xff00,
              usage: 1,
              input: [],
              output: [],
              feature: [{ id: 0, items: [{ size: 8, count: 90 }] }]
            }
          ]
        },
        adapter: {
          adapterId: 'razer-mouse-config',
          model: 'Synthetic Basilisk',
          vendorId: 0x1532,
          productId,
          connection: 'wired',
          writeMode: 'experimental-device',
          hardwareVerified: false,
          evidence: []
        }
      };
      const inspection = {
        schemaVersion: 1,
        kind: 'driverless-native-descriptor',
        source: 'mock',
        capturedAt: '2026-10-03T00:00:00.000Z',
        qualification: 'unverified',
        candidate: Object.fromEntries(Object.entries(candidate).filter(([key]) => key !== 'id')),
        descriptor: { hex: '0501', byteLength: 2, sha256: 'a'.repeat(64), possiblyTruncated: false }
      };
      const requests = [],
        frames = [];
      const owner = new MouseBridgeConnection('http://127.0.0.1:17847', async (url, options) => {
        const route = new URL(url).pathname,
          body = JSON.parse(options.body);
        requests.push({ route, body });
        assert.equal(validRequestBody(route, body), true);
        if (route === '/v1/pair')
          return json({ protocol: 3, source: 'mock', sessionId: 'b'.repeat(64), expiresAt: expiresAt() });
        if (route === '/v1/candidates')
          return json({ source: 'mock', candidates: [candidate], expiresAt: expiresAt() });
        if (route === '/v1/inspect')
          return json({ source: 'mock', inspection, selection, expiresAt: expiresAt() });
        const envelope = { protocol: 3, source: 'mock', generation, operationId: body.operationId };
        if (route === '/v1/connect') {
          const state = await actual.connect();
          assert.equal(isNativeState(state), true);
          return json({ ...envelope, state, observedRevision: '5'.repeat(32), expiresAt: expiresAt() });
        }
        assert.equal(route, '/v1/write');
        assert.deepEqual(body.args, { id: 'scrollSmartReel', values: { enabled: 1 } });
        const phase = event => frames.push({ ...envelope, type: 'phase', phase: event.detail });
        actual.addEventListener('writephasechange', phase);
        try {
          const result = await dispatchWrite(actual, body, { DeviceError });
          assert.equal(isWriteResult(result), true);
          frames.push({
            ...envelope,
            type: 'result',
            result,
            observedRevision: '4'.repeat(32),
            expiresAt: expiresAt()
          });
        } catch (error) {
          frames.push({
            ...envelope,
            type: 'error',
            error: deviceErrorData(error),
            observedRevision: null,
            expiresAt: null
          });
        } finally {
          actual.removeEventListener('writephasechange', phase);
        }
        assert.ok(frames.every(frame => isWriteFrame(frame, 'mock', generation, body.operationId)));
        return new Response(frames.map(frame => JSON.stringify(frame) + '\n').join(''), {
          headers: { 'Content-Type': 'application/x-ndjson' }
        });
      });
      t.after(() => owner.cancel());
      await owner.pair('c'.repeat(64));
      await owner.list();
      const admitted = await owner.inspect(candidate),
        client = owner.createSession(admitted.selection);
      const connected = await client.connect();
      assert.equal(connected.telemetry.firmware, '1.12');
      const before = requests.length;
      for (const values of [{ enabled: true }, { enabled: 2 }, { enabled: 1, other: 0 }]) {
        await assert.rejects(client.setSettingGroup('scrollSmartReel', values, { confirm: true }));
        assert.equal(
          validRequestBody('/v1/write', {
            generation,
            operationId: '9'.repeat(32),
            observedRevision: '5'.repeat(32),
            confirm: true,
            method: 'setSettingGroup',
            args: { id: 'scrollSmartReel', values }
          }),
          false
        );
      }
      assert.equal(requests.length, before);
      const pending = client.setSettingGroup('scrollSmartReel', { enabled: 1 }, { confirm: true });
      if (ignored)
        await assert.rejects(pending, error => error.code === 'readback-mismatch' && error.mayHaveChanged);
      else {
        const result = await pending;
        assert.equal(
          result.state.settingGroups.find(group => group.id === 'scrollSmartReel').fields[0].current,
          1
        );
        assert.equal(result.state.telemetry.firmware, '1.12');
        assert.equal(result.transition, undefined);
      }
      const sets = device.sends.filter(q => !(q[7] & 128));
      assert.equal(sets.length, 1);
      assert.deepEqual([...sets[0].slice(5, 10)], [2, 2, 0x17, 1, 1]);
      const at = device.sends.indexOf(sets[0]);
      assert.equal(device.sends.slice(at + 1).filter(q => q[6] === 2 && q[7] === 0x97).length, 2);
      assert.deepEqual(
        frames.filter(frame => frame.type === 'phase').map(frame => frame.phase),
        ['checking', 'sending', 'verifying']
      );
    }
});
