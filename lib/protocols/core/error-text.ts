import type { DeviceErrorCode, DeviceErrorData, SettingKey } from './device-error';

type Locale = 'zh' | 'en';
interface Text { zh: string; en: string }

/** Labels match the ones the settings controls already show. */
export const SETTING_LABELS: Record<SettingKey, Text> = {
  dpi: { zh: 'DPI', en: 'DPI' },
  pollingRate: { zh: '回报率', en: 'Polling rate' },
  liftOffDistance: { zh: '抬升高度', en: 'Lift-off distance' },
  debounce: { zh: '按键去抖', en: 'Click debounce' },
  activeDpiStage: { zh: '当前档位', en: 'Active stage' },
  dpiStage: { zh: 'DPI 档位', en: 'DPI stage' },
  motionSync: { zh: 'Motion Sync', en: 'Motion Sync' },
  angleSnapping: { zh: '直线修正', en: 'Angle snapping' },
  angleTuning: { zh: '角度调整', en: 'Angle tuning' },
  sleepTimeout: { zh: '自动休眠', en: 'Automatic sleep' },
  buttonMapping: { zh: '按键映射', en: 'Button mapping' },
  dpiTable: { zh: 'DPI 档位表', en: 'DPI stage table' },
  dpiColor: { zh: 'DPI 档位颜色', en: 'DPI stage color' },
  buttonAction: { zh: '按键功能', en: 'Button action' },
  keyboardBinding: { zh: '键盘按键绑定', en: 'Keyboard binding' },
  buttonParameters: { zh: '按键参数', en: 'Button parameters' },
  macro: { zh: '宏', en: 'Macro' },
  macroBinding: { zh: '宏绑定', en: 'Macro binding' },
  settingGroup: { zh: '设置组', en: 'Setting group' },
};

/**
 * The setting's label, or undefined when the error names no setting. A setting
 * group uses its own label from params.label.
 */
function settingLabel(data: DeviceErrorData, locale: Locale): string | undefined {
  if (!data.setting) return undefined;
  if (data.setting === 'settingGroup' && typeof data.params?.label === 'string') return data.params.label;
  return SETTING_LABELS[data.setting][locale];
}

/**
 * The numbered readback sentence, for DPI and polling rate only. Other
 * settings need a unit (mm) or on/off wording first, so they get the generic
 * readback text.
 */
function readbackNumbers(data: DeviceErrorData, locale: Locale): string | undefined {
  if (data.setting !== 'dpi' && data.setting !== 'pollingRate') return undefined;
  if (typeof data.expected !== 'number' || typeof data.observed !== 'number') return undefined;
  const label = SETTING_LABELS[data.setting][locale];
  const unit = data.setting === 'pollingRate' ? ' Hz' : '';
  const expected = `${data.expected}${unit}`;
  const observed = `${data.observed}${unit}`;
  if (locale === 'zh') {
    return `${label} 回读未确认：目标 ${expected}，设备返回 ${observed}。`
      + '请重新读取确认当前值。';
  }
  return `${label} readback is unconfirmed: requested ${expected}, device returned ${observed}. `
    + 'Read again to check the current value.';
}

function valueRange(data: DeviceErrorData): string | undefined {
  const { min, max } = data.params ?? {};
  return typeof min === 'number' && typeof max === 'number' ? `${min}–${max}` : undefined;
}

type Entry = Record<Locale, (data: DeviceErrorData) => string>;

/** Every code has zh and en text. A missing code is a type error. */
export const ERROR_TEXT: Record<DeviceErrorCode, Entry> = {
  'consent-required': {
    zh: () => '需要先确认，才会读取或修改设备。',
    en: () => 'Confirmation is required before the device is read or changed.',
  },
  'not-connected': {
    zh: () => '设备未连接，请先连接设备。',
    en: () => 'The device is not connected. Connect it first.',
  },
  'invalid-value': {
    zh: data => {
      const setting = settingLabel(data, 'zh') ?? '这个设置';
      const range = valueRange(data);
      if (range) return `${setting}的值不在设备报告的范围内（${range}）。`;
      return `${setting}的值不在设备报告的范围内。`;
    },
    en: data => {
      const setting = settingLabel(data, 'en') ?? 'setting';
      const range = valueRange(data);
      if (range) return `The ${setting} value is outside the range the device reports (${range}).`;
      return `The ${setting} value is outside the range the device reports.`;
    },
  },
  'unavailable': {
    zh: data => `当前设置中没有可修改的${settingLabel(data, 'zh') ?? '这一项'}。`,
    en: data => `${settingLabel(data, 'en') ?? 'This setting'} cannot be changed in the current settings.`,
  },
  'read-only': {
    zh: data => {
      const setting = settingLabel(data, 'zh') ?? '这个设置';
      return `${setting}这次没有读取成功，不能修改。请重新读取设置。`;
    },
    en: data => {
      const setting = settingLabel(data, 'en') ?? 'This setting';
      return `${setting} was not read successfully, so it cannot be changed. Read the settings again.`;
    },
  },
  'stale': {
    zh: () => '设备设置在显示后已改变，本次没有写入。请重新读取后再修改。',
    en: () => 'The device changed after it was displayed; nothing was written. Read again, then edit.',
  },
  'rule-violation': {
    zh: data => data.params?.rule === 'keep-left-click' ? '至少保留一个左键绑定。'
      : data.params?.rule === 'unbind-before-delete' ? '请先解除宏绑定再删除。'
        : '这次修改不符合设备的规则，没有写入。',
    en: data => data.params?.rule === 'keep-left-click' ? 'Keep at least one button bound to left click.'
      : data.params?.rule === 'unbind-before-delete' ? 'Unbind the macro before deleting it.'
        : 'This change breaks a device rule; nothing was written.',
  },
  'busy-elsewhere': {
    zh: () => '设备正被另一个会话或程序占用。请关闭其他标签页或厂商驱动后重试。',
    en: () => 'The device is in use by another session or program. Close other tabs or the vendor driver, then retry.',
  },
  // Raised when the browser refuses to open the device on macOS (Razer), where
  // the fix is the Input Monitoring permission.
  'access-denied': {
    zh: () => '浏览器没有获得打开设备的权限。在 macOS 上，请在“系统设置 → 隐私与安全性 → 输入监控”中允许这个浏览器，'
      + '然后完全退出并重新打开浏览器。关闭其他鼠标配置软件，重新连接鼠标后再试。',
    en: () => 'The browser was not allowed to open the device. On macOS, allow this browser under System Settings → '
      + 'Privacy & Security → Input Monitoring, then fully quit and reopen the browser. '
      + 'Close other mouse configuration apps and reconnect the mouse before trying again.',
  },
  'identity-changed': {
    zh: () => '设备身份或接口已改变，会话已关闭。请重新连接。',
    en: () => 'The device identity or interface changed, so the session closed. Reconnect.',
  },
  'disconnected': {
    zh: () => '设备已断开，请重新连接。',
    en: () => 'The device disconnected. Reconnect it.',
  },
  'cancelled': {
    zh: () => '会话已取消，请重新连接。',
    en: () => 'The session was cancelled. Reconnect to continue.',
  },
  'timeout': {
    zh: () => '设备没有及时响应，会话已关闭。请退出其他鼠标驱动后重新连接。',
    en: () => 'The device did not respond in time, so the session closed. Quit other mouse drivers, then reconnect.',
  },
  'transport': {
    // No next step here: the page knows whether the mouse is still plugged in
    // and offers Read again or Reconnect accordingly.
    zh: () => '浏览器与设备的通信失败，会话已关闭。',
    en: () => 'Communication between the browser and the device failed, so the session closed.',
  },
  'close-failed': {
    zh: () => '设备连接未能关闭。请再次断开后再重新连接。',
    en: () => 'The device connection did not close. Disconnect again before reconnecting.',
  },
  'device-not-ready': {
    zh: () => '设备持续忙碌，没有返回结果。请唤醒鼠标后重新连接。',
    en: () => 'The device stayed busy and returned no result. Wake the mouse, then reconnect.',
  },
  'device-rejected': {
    zh: () => '设备拒绝了这次请求，会话已关闭。',
    en: () => 'The device rejected the request, so the session closed.',
  },
  'protocol': {
    zh: () => '设备回复的格式不在已审核的协议范围内，会话已关闭。',
    en: () => 'The device replied in a format outside the reviewed protocol, so the session closed.',
  },
  'unsupported': {
    zh: () => '当前型号、固件或配置档不在已验证范围内，只能读取。',
    en: () => 'This model, firmware or profile is outside the verified range, so it can only be read.',
  },
  'changed-during-read': {
    zh: () => '读取期间设置发生变化，请重新读取。',
    en: () => 'The settings changed while they were being read. Read again.',
  },
  'write-unconfirmed': {
    zh: () => '修改已发送但设备没有确认，设备可能已改变。请重新读取确认。',
    en: () => 'The change was sent but the device did not confirm it; the device may have changed. '
      + 'Read again to check.',
  },
  'readback-mismatch': {
    zh: data => readbackNumbers(data, 'zh') ?? '设备返回的设置值与目标不一致，请重新读取确认。',
    en: data => readbackNumbers(data, 'en') ?? 'The device returned a different setting value. Read again to confirm.',
  },
  'internal': {
    zh: () => '程序内部错误，操作没有完成。请重新连接后再试。',
    en: () => 'Internal error; the operation did not finish. Reconnect and try again.',
  },
  'unclassified': {
    zh: () => '操作未完成，会话已关闭。请重新连接后再试，技术信息见下方。',
    en: () => 'The operation did not finish and the session closed. Reconnect and try again; '
      + 'technical details are below.',
  },
};

export function formatDeviceError(data: DeviceErrorData, locale: Locale): string {
  return ERROR_TEXT[data.code][locale](data);
}

export interface DeviceErrorDescription {
  /** The user-facing sentence. */
  summary: string;
  /** The English diagnostic, for the technical details. */
  detail: string;
  mayHaveChanged: boolean;
}

export function describeDeviceError(data: DeviceErrorData, locale: Locale): DeviceErrorDescription {
  return { summary: formatDeviceError(data, locale), detail: data.message, mayHaveChanged: data.mayHaveChanged };
}
