import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const vite = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, root, configFile: false, appType: 'custom', resolve: { alias: { '@': root } }, server: { middlewareMode: true, hmr: false, ws: false } });
after(() => vite.close());
const {
  DeviceError, ERROR_CATEGORY, LEGACY_CODES, SETTING_KEYS, deviceErrorData, isTransportRejection, tagTransportRejection, toDeviceError,
} = await vite.ssrLoadModule('/lib/protocols/core/device-error.ts');
const { ERROR_TEXT, SETTING_LABELS, describeDeviceError, formatDeviceError } = await vite.ssrLoadModule('/lib/protocols/core/error-text.ts');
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

test('access-denied shows where macOS lets the browser open the device, with the diagnostic in the details', () => {
  const error = new DeviceError('access-denied', 'Failed to open the device. On macOS, check System Settings.');
  assert.equal(hardwareSessionErrorMessage(error, 'en'), 'The browser was not allowed to open the device. '
    + 'On macOS, allow this browser under System Settings → Privacy & Security → Input Monitoring, '
    + 'then fully quit and reopen the browser. Close other mouse configuration apps and reconnect the mouse before trying again.');
  assert.equal(hardwareSessionErrorMessage(error, 'zh'), '浏览器没有获得打开设备的权限。'
    + '在 macOS 上，请在“系统设置 → 隐私与安全性 → 输入监控”中允许这个浏览器，然后完全退出并重新打开浏览器。'
    + '关闭其他鼠标配置软件，重新连接鼠标后再试。');
  assert.equal(hardwareSessionErrorDetail(error), 'Failed to open the device. On macOS, check System Settings.');
  assert.equal(hardwareSessionMayHaveChanged(error, 'read'), false);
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

test('the data view survives structured cloning and keeps only clone-safe params', () => {
  const error = new DeviceError('invalid-value', 'Probe DPI 50 is below 100.', { setting: 'dpi', params: { min: 100, max: 1600, flag: true, none: null, nested: { a: 1 } }, cause: new Error('inner') });
  const data = deviceErrorData(error);
  assert.deepEqual(data.params, { min: 100, max: 1600, flag: true, none: null });
  assert.deepEqual(structuredClone(data), data);
  assert.equal(formatDeviceError(data, 'zh'), 'DPI的值不在设备报告的范围内（100–1600）。');
  assert.equal(formatDeviceError(data, 'en'), 'The DPI value is outside the range the device reports (100–1600).');
});

test('DeviceError keeps the message and cause, derives the category, and defaults to ending the session', () => {
  const cause = new Error('inner');
  const error = new DeviceError('readback-mismatch', 'Probe readback differs.', { setting: 'dpi', expected: 800, observed: 400, cause });
  assert.ok(error instanceof Error);
  assert.equal(error.name, 'DeviceError');
  assert.equal(error.message, 'Probe readback differs.');
  assert.equal(error.cause, cause);
  assert.equal(error.category, 'write');
  assert.equal(error.keepSession, false);
  assert.equal(error.refresh, false);
  assert.equal(error.mayHaveChanged, false);
  assert.equal(error.terminal, false);
  assert.equal('cause' in new DeviceError('timeout', 'x'), false);
  const legacy = new DeviceError('FINALMOUSE_READBACK_MISMATCH', 'Finalmouse setting readback mismatch.');
  assert.equal(legacy.code, 'FINALMOUSE_READBACK_MISMATCH');
  assert.equal(legacy.category, 'write');
});

test('toDeviceError passes a DeviceError through, and wraps a tagged device rejection as transport', () => {
  const own = new DeviceError('stale', 'x', { keepSession: true });
  assert.equal(toDeviceError(own), own);
  const rejection = new DOMException('Lost.', 'NetworkError');
  assert.equal(isTransportRejection(rejection), false);
  tagTransportRejection(rejection);
  tagTransportRejection('a string cannot be tagged');
  assert.equal(isTransportRejection(rejection), true);
  assert.equal(isTransportRejection('a string cannot be tagged'), false);
  const wrapped = toDeviceError(rejection);
  assert.equal(wrapped.code, 'transport');
  assert.equal(wrapped.message, 'Lost.');
  assert.equal(wrapped.cause, rejection);
  assert.equal(toDeviceError(new Error('bug')).code, 'unclassified');
  assert.equal(toDeviceError(new Error('bug')).keepSession, false);
});

test('the catalog texts named in the design, and the rule and setting-group details', () => {
  const data = (code, extra = {}) => ({ code, category: ERROR_CATEGORY[code], message: 'x', mayHaveChanged: false, terminal: false, ...extra });
  const zh = (code, extra) => formatDeviceError(data(code, extra), 'zh');
  assert.equal(zh('read-only', { setting: 'pollingRate' }), '回报率这次没有读取成功，不能修改。请重新读取设置。');
  assert.equal(formatDeviceError(data('read-only', { setting: 'pollingRate' }), 'en'), 'Polling rate was not read successfully, so it cannot be changed. Read the settings again.');
  assert.equal(zh('stale'), '设备设置在显示后已改变，本次没有写入。请重新读取后再修改。');
  assert.equal(zh('write-unconfirmed'), '修改已发送但设备没有确认，设备可能已改变。请重新读取确认。');
  assert.equal(zh('timeout'), '设备没有及时响应，会话已关闭。请退出其他鼠标驱动后重新连接。');
  assert.equal(zh('disconnected'), '设备已断开，请重新连接。');
  assert.equal(zh('busy-elsewhere'), '设备正被另一个会话或程序占用。请关闭其他标签页或厂商驱动后重试。');
  assert.equal(zh('consent-required'), '需要先确认，才会读取或修改设备。');
  assert.equal(zh('unavailable', { setting: 'debounce' }), '当前设置中没有可修改的按键去抖。');
  assert.equal(zh('device-not-ready'), '设备持续忙碌，没有返回结果。请唤醒鼠标后重新连接。');
  assert.equal(zh('device-rejected'), '设备拒绝了这次请求，会话已关闭。');
  assert.equal(zh('protocol'), '设备回复的格式不在已审核的协议范围内，会话已关闭。');
  assert.equal(zh('unsupported'), '当前型号、固件或配置档不在已验证范围内，只能读取。');
  assert.equal(zh('changed-during-read'), '读取期间设置发生变化，请重新读取。');
  assert.equal(zh('rule-violation', { params: { rule: 'keep-left-click' } }), '至少保留一个左键绑定。');
  assert.equal(zh('rule-violation', { params: { rule: 'unbind-before-delete' } }), '请先解除宏绑定再删除。');
  assert.equal(zh('unclassified'), '操作未完成，会话已关闭。请重新连接后再试，技术信息见下方。');
  assert.equal(zh('unavailable', { setting: 'settingGroup', params: { label: '传感器设置' } }), '当前设置中没有可修改的传感器设置。');
  assert.equal(zh('unavailable', { setting: 'settingGroup' }), '当前设置中没有可修改的设置组。');
});

test('describeDeviceError gives the sentence, the English diagnostic and whether the device may have changed', () => {
  const error = new DeviceError('write-unconfirmed', 'Probe ACK missing after SET 0x0a.');
  error.mayHaveChanged = true;
  assert.deepEqual(describeDeviceError(deviceErrorData(error), 'en'), {
    summary: 'The change was sent but the device did not confirm it; the device may have changed. Read again to check.',
    detail: 'Probe ACK missing after SET 0x0a.',
    mayHaveChanged: true,
  });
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
