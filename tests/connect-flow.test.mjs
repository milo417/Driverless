// The connect panel's step model, its notices in both languages, and the
// catalog listings the result card reads.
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
const flow = await vite.ssrLoadModule('/lib/connect-flow.ts');
const { catalogListingsFor } = await vite.ssrLoadModule('/lib/catalog-lookup.ts');

const han = /\p{Script=Han}/u;
const base = {
  choosing: false,
  chosen: true,
  retained: false,
  recognized: true,
  identificationOnly: false,
  disconnected: false,
  settings: 'working'
};
const states = input => flow.connectSteps({ ...base, ...input }).map(step => `${step.id}:${step.state}`);

test('the steps say where a first-time user is', () => {
  // Nothing chosen yet, or the chooser is open.
  assert.deepEqual(states({ chosen: false }), ['choose:active', 'recognize:upcoming', 'settings:upcoming']);
  assert.deepEqual(states({ choosing: true }), ['choose:active', 'recognize:upcoming', 'settings:upcoming']);
  // A catalog choice is pending: the previous device's details do not count as chosen.
  assert.deepEqual(states({ retained: true }), ['choose:active', 'recognize:upcoming', 'settings:upcoming']);
  // A driver took the device: reading, ready, failed, unplugged.
  assert.deepEqual(states({}), ['choose:done', 'recognize:done', 'settings:active']);
  assert.deepEqual(states({ settings: 'ready' }), ['choose:done', 'recognize:done', 'settings:done']);
  assert.deepEqual(states({ settings: 'failed' }), ['choose:done', 'recognize:done', 'settings:problem']);
  assert.deepEqual(states({ settings: 'closed' }), ['choose:done', 'recognize:done', 'settings:problem']);
  assert.deepEqual(states({ settings: 'ready', disconnected: true }), [
    'choose:done',
    'recognize:done',
    'settings:problem'
  ]);
  // No driver: the flow ends in the result card, never in settings.
  assert.deepEqual(states({ recognized: false }), ['choose:done', 'recognize:attention', 'result:active']);
  assert.deepEqual(states({ recognized: false, disconnected: true }), [
    'choose:done',
    'recognize:attention',
    'result:problem'
  ]);
  // Identify-only catalog entries end in the result card too, even with a driver.
  assert.deepEqual(states({ identificationOnly: true }), ['choose:done', 'recognize:done', 'result:active']);
});

test('the live status sits on the furthest step reached', () => {
  const steps = [
    { id: 'choose', state: 'done' },
    { id: 'recognize', state: 'attention' },
    { id: 'result', state: 'active' }
  ];
  assert.equal(flow.liveStep(steps).id, 'result');
  assert.equal(
    flow.liveStep([
      { id: 'choose', state: 'active' },
      { id: 'recognize', state: 'upcoming' },
      { id: 'settings', state: 'upcoming' }
    ]).id,
    'choose'
  );
});

test('connection statuses and spinners follow reading, writes and terminal settings states', () => {
  const input = {
    busy: false,
    chosen: true,
    retained: false,
    recognized: true,
    identificationOnly: false,
    disconnected: false
  };
  const cases = [
    [null, 'USB 已选择', 'USB selected', 'active', '', true],
    ['reading', '正在读取设置', 'Reading settings', 'active', '', true],
    ['ready', '设置读取成功', 'Settings ready', 'done', 'connected', false],
    ['applying', '正在应用设置', 'Applying settings', 'active', '', true],
    ['checking', '检查当前设置', 'Checking current settings', 'active', '', true],
    ['sending', '发送修改', 'Sending changes', 'active', '', true],
    ['verifying', '回读确认', 'Verifying readback', 'active', '', true],
    ['failed', '设置操作未完成', 'Settings operation failed', 'problem', 'failed', false],
    ['closing', '正在关闭设置会话', 'Closing settings session', 'active', '', true],
    ['closed', '设置会话已关闭', 'Settings session closed', 'problem', '', false]
  ];
  for (const [phase, zh, en, state, tone, working] of cases) {
    for (const locale of ['zh', 'en']) {
      const view = flow.connectView({ ...input, phase }, locale);
      assert.equal(view.stage, 'settings', `${phase}/${locale}`);
      assert.equal(view.steps[2].state, state);
      assert.equal(view.statusText, locale === 'en' ? en : zh);
      assert.equal(view.statusTone, tone);
      assert.equal(view.working, working);
    }
  }
});

test('disconnect, retained details and identification take priority over an earlier session phase', () => {
  const input = {
    busy: false,
    chosen: true,
    retained: false,
    recognized: true,
    identificationOnly: false,
    disconnected: false,
    phase: 'ready'
  };
  const cases = [
    [{ disconnected: true }, '已断开', 'Disconnected', 'settings', 'problem', 'failed', false],
    [
      { retained: true, busy: true },
      '请在浏览器窗口中选择',
      'Pick a device in the browser window',
      'settings',
      'upcoming',
      'connected',
      true
    ],
    [{ retained: true }, '资料已保留', 'Details retained', 'settings', 'upcoming', 'connected', false],
    [{ identificationOnly: true }, '已识别', 'Identified', 'result', 'active', '', false],
    [
      { recognized: false, phase: null },
      '当前接口未适配',
      'Interface not adapted',
      'result',
      'active',
      'unsupported',
      false
    ]
  ];
  for (const [changes, zh, en, stage, state, tone, working] of cases) {
    for (const locale of ['zh', 'en']) {
      const view = flow.connectView({ ...input, ...changes }, locale);
      assert.equal(view.statusText, locale === 'en' ? en : zh);
      assert.equal(view.stage, stage);
      assert.equal(view.steps[2].state, state);
      assert.equal(view.statusTone, tone);
      assert.equal(view.working, working);
    }
  }
  const disconnected = flow.connectView({ ...input, retained: true, busy: true, disconnected: true }, 'en');
  assert.equal(disconnected.statusText, 'Disconnected');
  assert.equal(disconnected.working, false);
});

test('a closed or empty supported-devices chooser offers every HID device next', () => {
  const closed = Object.assign(new Error('No device selected.'), { name: 'NotFoundError' });
  for (const hasDevice of [false, true]) {
    assert.equal(flow.chooserErrorNotice(closed, 'supported', hasDevice).action, 'show-all');
    assert.equal(flow.emptyChoiceNotice('supported', hasDevice).action, 'show-all');
  }
  // With a device on screen, the notice says it is still there.
  assert.match(flow.emptyChoiceNotice('supported', true).en, /current device is unchanged/);
  assert.match(flow.emptyChoiceNotice('supported', false).en, /cannot configure it yet/);
  // The other choosers keep their own next step.
  assert.equal(flow.chooserErrorNotice(closed, 'all', false).action, 'guide');
  assert.equal(flow.chooserErrorNotice(closed, 'catalog', true).action, 'catalog');
  assert.equal(
    flow.chooserErrorNotice(Object.assign(new Error('x'), { name: 'SecurityError' }), 'supported', false)
      .action,
    'guide'
  );
  assert.equal(flow.emptyChoiceNotice('restore', false).action, 'guide');
  assert.equal(flow.emptyChoiceNotice('catalog', true).action, 'catalog');
});

test('every connect notice exists in Chinese and English', () => {
  const error = name => Object.assign(new Error(name), { name });
  const notices = [
    flow.NO_WEBHID_NOTICE,
    flow.CATALOG_MATCH_NOTICE,
    ...['supported', 'all', 'restore', 'catalog'].flatMap(mode =>
      [false, true].flatMap(hasDevice => [
        flow.emptyChoiceNotice(mode, hasDevice),
        ...[error('NotFoundError'), error('NotAllowedError'), error('SecurityError'), new Error('other')].map(
          cause => flow.chooserErrorNotice(cause, mode, hasDevice)
        )
      ])
    )
  ];
  for (const notice of notices) {
    assert.match(notice.zh, han, notice.en);
    assert.ok(notice.en && !han.test(notice.en), notice.en);
  }
});

test('the result card reads catalog listings for the USB ID, including local drivers', () => {
  const record = {
    id: 'r1',
    sourceId: 'fixture',
    brand: 'pid.codes',
    model: 'pid.codes Test mouse',
    protocol: 'x',
    identifiers: [{ vendorId: 0x1209, productId: 0x0001 }],
    identityKind: 'usb-product',
    sourceUrl: 'https://pid.codes/',
    upstreamStatus: 'not-stated',
    upstreamVerified: null,
    mouseLabStatus: 'catalog-only'
  };
  assert.deepEqual(catalogListingsFor([record], 0x1209, 0x0001), [
    { name: 'pid.codes Test mouse', status: 'not-adapted' }
  ]);
  assert.deepEqual(catalogListingsFor([record], 0x1209, 0x0002), []);
  // With no catalog at all, a USB ID a driver lists still shows up as supported.
  const scyrox = catalogListingsFor([], 0x3554, 0xf5f6);
  assert.ok(scyrox.length > 0);
  assert.ok(
    scyrox.every(listing => listing.status !== 'not-adapted'),
    JSON.stringify(scyrox)
  );
});
