import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, root, configFile: false, appType: 'custom', resolve: { alias: { '@': root } }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const {
  DeviceError, ERROR_CATEGORY, LEGACY_CODES, SETTING_KEYS, deviceErrorData,
} = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
const { ERROR_TEXT, SETTING_LABELS, formatDeviceError } = await vite.ssrLoadModule('/lib/protocols/core/error-text.ts');
const { hardwareSessionErrorDetail, hardwareSessionErrorMessage, hardwareSessionMayHaveChanged } = await vite.ssrLoadModule('/components/hardware-session.tsx');

const CODES = Object.keys(ERROR_CATEGORY);
const finalmouseMismatch = (setting, expected, observed) => Object.assign(new Error('Finalmouse setting readback mismatch. Setting: x.'), { code: 'FINALMOUSE_READBACK_MISMATCH', setting, expected, observed });

test('every code has a category and non-empty zh and en text, with and without details', () => {
  assert.deepEqual(Object.keys(ERROR_TEXT).sort(), [...CODES].sort());
  const details = [{}, { setting: 'dpi' }, { setting: 'settingGroup', params: { label: 'Sensor' } }, { setting: 'pollingRate', expected: 1000, observed: 500, params: { min: 125, max: 8000, rule: 'keep-left-click' } }];
  for (const code of CODES) {
    assert.ok(['request', 'link', 'device', 'write', 'internal'].includes(ERROR_CATEGORY[code]), code);
    for (const extra of details) {
      const data = { code, category: ERROR_CATEGORY[code], message: 'diagnostic', mayHaveChanged: false, terminal: false, ...extra };
      for (const locale of ['zh', 'en']) {
        const text = formatDeviceError(data, locale);
        assert.equal(typeof text, 'string');
        assert.ok(text.trim().length > 0, `${code} ${locale}`);
        assert.doesNotMatch(text, /undefined|null|NaN|\[object/, `${code} ${locale}`);
      }
    }
  }
});

test('every setting key has zh and en labels', () => {
  assert.deepEqual(Object.keys(SETTING_LABELS).sort(), [...SETTING_KEYS].sort());
  for (const key of SETTING_KEYS) assert.ok(SETTING_LABELS[key].zh && SETTING_LABELS[key].en, key);
});

test('a readback mismatch with numbers reproduces the pinned Finalmouse sentences byte for byte', () => {
  const dpi = deviceErrorData(finalmouseMismatch('dpi', 1200, 800));
  assert.equal(formatDeviceError(dpi, 'zh'), 'DPI 回读未确认：目标 1200，设备返回 800。请重新读取确认当前值。');
  assert.equal(formatDeviceError(dpi, 'en'), 'DPI readback is unconfirmed: requested 1200, device returned 800. Read again to check the current value.');
  const rate = deviceErrorData(finalmouseMismatch('polling-rate', 2000, 1000));
  assert.equal(formatDeviceError(rate, 'zh'), '回报率 回读未确认：目标 2000 Hz，设备返回 1000 Hz。请重新读取确认当前值。');
  assert.equal(formatDeviceError(rate, 'en'), 'Polling rate readback is unconfirmed: requested 2000 Hz, device returned 1000 Hz. Read again to check the current value.');
  const color = deviceErrorData(finalmouseMismatch('indicator-color', { r: 1 }, { r: 2 }));
  assert.equal(formatDeviceError(color, 'zh'), '设备返回的设置值与目标不一致，请重新读取确认。');
  assert.equal(formatDeviceError(color, 'en'), 'The device returned a different setting value. Read again to confirm.');
});

test('only DPI and polling rate get the numbered readback sentence; lift-off and motion sync get the generic one', () => {
  const generic = {
    zh: '设备返回的设置值与目标不一致，请重新读取确认。',
    en: 'The device returned a different setting value. Read again to confirm.',
  };
  const liftOff = finalmouseMismatch('lift-off-distance', 2, 1);
  const motionSync = finalmouseMismatch('motion-sync', 1, 0);
  const coded = new DeviceError('readback-mismatch', 'Probe lift-off readback 1, expected 2.', {
    setting: 'liftOffDistance', expected: 2, observed: 1,
  });
  for (const error of [liftOff, motionSync, coded]) {
    for (const locale of ['zh', 'en']) {
      assert.equal(formatDeviceError(deviceErrorData(error), locale), generic[locale], `${error.message} ${locale}`);
      assert.equal(hardwareSessionErrorMessage(error, locale), generic[locale], `${error.message} ${locale}`);
    }
    assert.equal(hardwareSessionErrorDetail(error), error.message);
  }
});

test('LEGACY_CODES maps the Finalmouse code, only polling-rate maps to a setting key, and non-scalar values are dropped', () => {
  assert.deepEqual(LEGACY_CODES, { FINALMOUSE_READBACK_MISMATCH: 'readback-mismatch' });
  const data = deviceErrorData(finalmouseMismatch('polling-rate', 2000, 1000));
  assert.deepEqual(data, {
    code: 'readback-mismatch', category: 'write', message: 'Finalmouse setting readback mismatch. Setting: x.',
    mayHaveChanged: true, terminal: false, setting: 'pollingRate', expected: 2000, observed: 1000,
  });
  assert.equal(deviceErrorData(finalmouseMismatch('dpi', 1200, 800)).setting, 'dpi');
  for (const setting of ['lift-off-distance', 'motion-sync', 'click-mode', 'toString']) {
    assert.equal(deviceErrorData(finalmouseMismatch(setting, 2, 1)).setting, undefined, setting);
  }
  assert.equal(deviceErrorData({ code: 'timeout', message: 'x', setting: 'liftOffDistance' }).setting, 'liftOffDistance');
  const objects = deviceErrorData(finalmouseMismatch('indicator-color', { r: 1 }, [2]));
  assert.equal('expected' in objects, false);
  assert.equal('observed' in objects, false);
});

test('only a string code from the catalog counts: DOMException, Node and prototype codes do not', () => {
  assert.equal(deviceErrorData(new DOMException('Lost.', 'NetworkError')), undefined);
  assert.equal(deviceErrorData(Object.assign(new Error('x'), { code: 'ERR_INVALID_STATE' })), undefined);
  for (const code of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal(deviceErrorData({ code, message: 'x' }), undefined);
  for (const value of [null, undefined, 'timeout', 42, new Error('plain')]) assert.equal(deviceErrorData(value), undefined);
  assert.equal(deviceErrorData({ code: 'timeout', message: 'bridged' }).code, 'timeout');
});

test('the UI shows the catalog sentence for a device error and keeps the old paths for every other error', () => {
  const timeout = new DeviceError('timeout', 'Incott transport timed out. Reconnect to inspect the result.');
  assert.equal(hardwareSessionErrorMessage(timeout, 'zh'), '设备没有及时响应，会话已关闭。请退出其他鼠标驱动后重新连接。');
  assert.equal(hardwareSessionErrorDetail(timeout), 'Incott transport timed out. Reconnect to inspect the result.');
  assert.equal(hardwareSessionErrorMessage(finalmouseMismatch('dpi', 1200, 800), 'en'), 'DPI readback is unconfirmed: requested 1200, device returned 800. Read again to check the current value.');
  assert.equal(hardwareSessionErrorMessage(new Error('Transport closed'), 'zh'), 'Transport closed');
  assert.equal(hardwareSessionErrorDetail(new Error('Transport closed')), '');
  assert.equal(hardwareSessionErrorMessage(new Error('Finalmouse setting readback mismatch.'), 'en'), 'The device returned a different setting value. Read again to confirm.');
  assert.equal(hardwareSessionErrorMessage(new DOMException('Lost.', 'NetworkError'), 'en'), 'Lost.');
  assert.equal(hardwareSessionErrorMessage(undefined, 'en'), 'The operation did not finish. Please retry.');
});

test('the write notice follows mayHaveChanged for a device error and the operation kind for any other error', () => {
  const unsent = new DeviceError('unavailable', 'Probe has no polling rate.', { keepSession: true });
  const sent = new DeviceError('unclassified', 'Probe codec failed after SET.');
  sent.mayHaveChanged = true;
  assert.equal(hardwareSessionMayHaveChanged(unsent, 'write'), false);
  assert.equal(hardwareSessionMayHaveChanged(sent, 'write'), true);
  assert.equal(hardwareSessionMayHaveChanged(new Error('plain'), 'write'), true);
  assert.equal(hardwareSessionMayHaveChanged(new Error('plain'), 'read'), false);
  assert.equal(hardwareSessionMayHaveChanged(finalmouseMismatch('dpi', 1200, 800), 'write'), true);
});
