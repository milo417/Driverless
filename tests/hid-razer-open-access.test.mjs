// What the user reads when the browser refuses to open a Razer mouse.
//
// On macOS a refused open usually means the browser lacks the Input Monitoring
// permission. The Razer session reports that case as 'access-denied', so the
// headline walks the user to the setting in their own language, and the
// browser's message with the English steps stays as the diagnostic under the
// technical details. Any other open failure is a transport error. Nothing is
// sent to the device in either case.
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({
  root,
  configFile: false,
  appType: 'custom',
  resolve: { alias: { '@': root } },
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false }
});
after(() => vite.close());
const { createRazerSession } = await vite.ssrLoadModule('/lib/protocols/razer-session.ts');
const { hardwareSessionErrorDetail, hardwareSessionErrorMessage } = await vite.ssrLoadModule(
  '/components/hardware-session.tsx'
);

/** The one 90-byte Feature report every Razer configuration channel declares. */
const channel = () => ({
  usagePage: 12,
  usage: 1,
  inputReports: [],
  outputReports: [],
  children: [],
  featureReports: [{ reportId: 0, items: [{ reportSize: 8, reportCount: 90, usages: [0xff000002] }] }]
});

/** A Viper V3 Pro whose open() the browser rejects with the given error. */
class RefusedMouse {
  vendorId = 0x1532;
  productId = 0x00c1;
  collections = [channel()];
  opened = false;
  reports = 0;
  constructor(refusal) {
    this.refusal = refusal;
  }
  async open() {
    throw this.refusal;
  }
  async close() {
    this.opened = false;
  }
  async sendFeatureReport() {
    this.reports++;
  }
  async receiveFeatureReport() {
    this.reports++;
    return new DataView(new ArrayBuffer(90));
  }
}

/** Connects with navigator.platform set as a browser on that platform would report it. */
async function connectOn(platform, mouse) {
  const session = createRazerSession(mouse, { timeoutMs: 1000 });
  Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
  try {
    return {
      session,
      error: await session.connect().then(
        () => assert.fail('the open was refused'),
        error => error
      )
    };
  } finally {
    delete navigator.platform;
  }
}

test('a refused open on macOS ends the session as access-denied, with the Input Monitoring steps as the headline', async () => {
  const refusal = new DOMException('Failed to open the device.', 'NotAllowedError');
  const mouse = new RefusedMouse(refusal);
  const { session, error } = await connectOn('MacIntel', mouse);
  assert.equal(error.code, 'access-denied');
  assert.equal(error.cause, refusal);
  assert.equal(
    hardwareSessionErrorMessage(error, 'en'),
    'The browser was not allowed to open the device. ' +
      'On macOS, allow this browser under System Settings → Privacy & Security → Input Monitoring, ' +
      'then fully quit and reopen the browser. Close other mouse configuration apps and reconnect the mouse before trying again.'
  );
  assert.equal(
    hardwareSessionErrorMessage(error, 'zh'),
    '浏览器没有获得打开设备的权限。' +
      '在 macOS 上，请在“系统设置 → 隐私与安全性 → 输入监控”中允许这个浏览器，然后完全退出并重新打开浏览器。' +
      '关闭其他鼠标配置软件，重新连接鼠标后再试。'
  );
  const diagnostic =
    'Failed to open the device. On macOS, check System Settings → Privacy & Security → Input Monitoring ' +
    'for this browser, then fully quit and reopen the browser. Close other mouse configuration apps and reconnect the mouse before trying again.';
  assert.equal(error.message, diagnostic);
  assert.equal(hardwareSessionErrorDetail(error), diagnostic);
  assert.equal(await session.read().catch(later => later), error);
  assert.equal(mouse.reports, 0);
});

test('a refused open on another platform, and a macOS open failure that is not about permission, stay transport errors', async () => {
  const cases = [
    ['Win32', new DOMException('Failed to open the device.', 'NotAllowedError')],
    ['MacIntel', new Error('The HID device went away.')]
  ];
  for (const [platform, refusal] of cases) {
    const mouse = new RefusedMouse(refusal);
    const { error } = await connectOn(platform, mouse);
    assert.equal(error.code, 'transport', platform);
    assert.equal(error.message, refusal.message, platform);
    assert.equal(
      hardwareSessionErrorMessage(error, 'en'),
      'Communication between the browser and the device failed, so the session closed.'
    );
    assert.equal(hardwareSessionErrorDetail(error), refusal.message);
    assert.equal(mouse.reports, 0);
  }
});
