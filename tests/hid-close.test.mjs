import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const vite = await createServer({
  root: fileURLToPath(new URL('..', import.meta.url)),
  configFile: false,
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false }
});
after(() => vite.close());
const { createHidCloser } = await vite.ssrLoadModule('/lib/protocols/hid-close.ts');
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
function fixture() {
  const state = { owned: true, released: 0, opening: undefined };
  const device = {
    opened: true,
    calls: 0,
    async close() {
      this.calls++;
      this.opened = false;
    }
  };
  const close = createHidCloser({
    device,
    ownsDevice: () => state.owned,
    opening: () => state.opening,
    release: () => {
      state.owned = false;
      state.released++;
    },
    timeoutMs: 200,
    label: 'Synthetic'
  });
  return { state, device, close };
}

test('a failed close remains owned and an explicit retry can release the handle', async () => {
  const { state, device, close } = fixture();
  device.close = async () => {
    device.calls++;
    throw new Error('OS refused close');
  };
  await assert.rejects(close(), /OS refused/);
  assert.equal(state.owned, true);
  assert.equal(state.released, 0);
  device.close = async () => {
    device.calls++;
    device.opened = false;
  };
  await close();
  await close();
  assert.equal(device.calls, 2);
  assert.equal(state.released, 1);
});

test('timeouts retain one underlying close attempt until it finishes', async () => {
  const { state, device, close } = fixture();
  let finish;
  device.close = () => {
    device.calls++;
    return new Promise(resolve => {
      finish = () => {
        device.opened = false;
        resolve();
      };
    });
  };
  await assert.rejects(close(), /close timed out/);
  await assert.rejects(close(), /close timed out/);
  assert.equal(device.calls, 1);
  assert.equal(state.owned, true);
  const retry = close();
  finish();
  await retry;
  assert.equal(device.calls, 1);
  assert.equal(state.released, 1);
});

test('pending open must settle before close even if the OS already exposes opened=true', async () => {
  const { state, device, close } = fixture();
  let finish;
  state.opening = new Promise(resolve => {
    finish = resolve;
  });
  await assert.rejects(close(), /close timed out/);
  assert.equal(device.calls, 0);
  assert.equal(state.owned, true);
  const retry = close();
  finish();
  await retry;
  assert.equal(device.calls, 1);
  assert.equal(device.opened, false);
  assert.equal(state.released, 1);
});

test('a later open failure releases its reservation without closing an unrelated handle', async () => {
  const { state, device, close } = fixture();
  let rejectOpen;
  device.opened = false;
  state.opening = new Promise((_, reject) => {
    rejectOpen = reject;
  });
  const pending = close();
  rejectOpen(new Error('OS refused open'));
  await pending;
  assert.equal(device.calls, 0);
  assert.equal(state.released, 1);
  device.opened = true;
  await close();
  assert.equal(device.calls, 0);
  assert.equal(device.opened, true);
});

test('resolving close while still open cannot release ownership', async () => {
  const { state, device, close } = fixture();
  device.close = async () => {
    device.calls++;
  };
  await assert.rejects(close(), /remained open/);
  assert.equal(state.owned, true);
  assert.equal(state.released, 0);
});

test('ownership is checked again after pending open and a completed close error may release', async () => {
  const first = fixture();
  let finish;
  first.state.opening = new Promise(resolve => {
    finish = resolve;
  });
  const pending = first.close();
  await tick();
  first.state.owned = false;
  finish();
  await pending;
  assert.equal(first.device.calls, 0);
  assert.equal(first.state.released, 0);
  const second = fixture();
  second.device.close = async () => {
    second.device.opened = false;
    throw new Error('already closed');
  };
  await second.close();
  assert.equal(second.state.released, 1);
});
