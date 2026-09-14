import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ root, configFile: false, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const { createDpiOperationRegistry, dpiSlotHasChange, dpiDomainContains, makeDpiSlotRequest } = await vite.ssrLoadModule('/lib/protocols/dpi-operations.ts');
const { canDispatchDpiOperation, canDispatchHardwareWrite, performDpiOperation, performHardwareWrite } = await vite.ssrLoadModule('/lib/protocols/control-actions.ts');
const { gloriousEternalDpiCode } = await vite.ssrLoadModule('/lib/protocols/glorious-codec.ts');
function fixture() {
  const target = { kind: 'stored-bank', sessionId: 'session-1', deviceId: 'mouse-a', linkId: 'usb', profileId: '2', bankId: 'dpi' };
  const snapshot = { observed: { target, enabledSlots: [{ id: '1', stage: 1, x: 800, y: 850 }] }, revision: { config: '1', capability: '1' }, rules: [{ slotId: '1', axes: 'linked-xy', domain: { kind: 'grid', min: 50, max: 12000, step: 50, origin: 50 } }] };
  const calls = [];
  const state = { adapterId: 'fixture', model: 'Fixture', protocolVersion: 'test', hardwareVerified: false, writeMode: 'experimental-device' };
  const port = createDpiOperationRegistry({ snapshot: () => snapshot, write: async (request, revalidate) => {
    revalidate(); calls.push(request);
    return { kind: 'confirmed', state, mutation: 'issued' };
  } });
  return { snapshot, port, state, calls };
}

test('offers and execution use one registration even when legacy setters are absent or refuse live DPI', async () => {
  const f = fixture(), projection = f.port.describe(), offer = projection.operations[0];
  const state = { ...f.state, dpiControl: projection }, request = makeDpiSlotRequest(offer, 800);
  const session = { dpiOperations: f.port, setDpi() { throw Error('Live DPI unavailable'); } };
  assert.equal(dpiSlotHasChange(projection, offer, 800), true, 'the linked write changes Y');
  assert.equal(canDispatchDpiOperation(state, session, request), true);
  assert.equal((await performDpiOperation(session, request)).kind, 'confirmed');
  assert.equal(f.calls.length, 1);
  assert.equal(canDispatchHardwareWrite(state, session, 'dpiStage', 900, 1), false, 'the legacy API requires its own compatibility setter');
  await assert.rejects(performHardwareWrite(session, 'dpiStage', 900, 1));
  assert.equal(f.calls.length, 1, 'legacy dispatch must not silently upgrade to a different API');
});

test('the Glorious nonuniform domain accepts 10000 and 10100 but rejects 10050 without a brand branch', async () => {
  const f = fixture();
  const values = Array.from({ length: 240 }, (_, i) => (i + 1) * 50).filter(value => { try { gloriousEternalDpiCode(value); return true; } catch { return false; } });
  f.snapshot.rules[0].domain = { kind: 'values', values };
  for (const [value, expected] of [[50, true], [10000, true], [10050, false], [10100, true], [12000, true], [12050, false]]) {
    const offer = f.port.describe().operations[0];
    assert.equal(dpiDomainContains(offer.rule.domain, value), expected);
    const result = await f.port.execute(makeDpiSlotRequest(offer, value));
    assert.equal(result.kind === 'confirmed', expected);
  }
  assert.equal(f.calls.length, 4);
  assert.equal(f.port.describe().observed.target.profileId, '2');
  assert.equal(f.port.describe().observed.activeSlotId, undefined);
});

test('changed session, target, revision, availability and axis rules reject old requests before execution', async () => {
  for (const change of [
    f => { f.snapshot.observed.target.sessionId = 'replacement'; },
    f => { f.snapshot.observed.target.profileId = '3'; },
    f => { f.snapshot.observed.target.linkId = 'receiver'; },
    f => { f.snapshot.revision.config = '2'; },
    f => { f.snapshot.revision.capability = '2'; },
    f => { f.snapshot.rules[0].axes = 'x-only'; },
    f => { f.snapshot.rules[0].domain = { kind: 'values', values: [400] }; },
    f => { f.snapshot.blockedReason = 'Read again'; },
  ]) {
    const f = fixture(), projection = f.port.describe(), request = makeDpiSlotRequest(projection.operations[0], 800);
    change(f);
    assert.equal(canDispatchHardwareWrite({ ...f.state, dpiControl: projection }, { dpiOperations: f.port, setDpiStage() { throw Error('Must not dispatch'); } }, 'dpiStage', 800, 1), false);
    assert.equal((await f.port.execute(request)).kind, 'conflict');
    assert.equal(f.calls.length, 0);
  }
  const f = fixture(), request = makeDpiSlotRequest(f.port.describe().operations[0], 800);
  for (const bad of [{ ...request, kind: 'writeLive' }, { ...request, target: { ...request.target, kind: 'live' } }, { ...request, confirm: false }, { ...request, args: { kind: 'independent-xy', x: 800, y: 400 } }]) {
    assert.equal((await f.port.execute(bad)).kind, 'conflict');
  }
  assert.equal(f.calls.length, 0);
});

test('a missing transaction cannot register ready operations', () => {
  const f = fixture();
  assert.throws(() => createDpiOperationRegistry({ snapshot: () => f.snapshot }), /requires a bound transaction/);
});
