import type { DeviceWritePhase } from './protocols/write-progress';

/**
 * The connect panel walks a first-time user through three steps:
 * choose a device, let Driverless recognize it, then either its settings or,
 * when no driver accepts it, a result card saying what is known about it.
 */
export type ConnectStepId = 'choose' | 'recognize' | 'settings' | 'result';
export type ConnectStepState = 'upcoming' | 'active' | 'done' | 'attention' | 'problem';
export type ConnectStep = { id: ConnectStepId; state: ConnectStepState };

export interface ConnectFlowInput {
  /** The browser's device chooser is open. */
  choosing: boolean;
  /** A real device interface is on the page (not the demo). */
  chosen: boolean;
  /** A catalog choice is pending, so the details on screen are the previous device's. */
  retained: boolean;
  /** A registered driver accepts the chosen interface. */
  recognized: boolean;
  /** The catalog entry had no USB IDs: identify the device, do not read its settings. */
  identificationOnly: boolean;
  disconnected: boolean;
  /** How reading or writing settings is going, once a driver took the device. */
  settings: 'working' | 'ready' | 'failed' | 'closed';
}

export function connectSteps(input: ConnectFlowInput): [ConnectStep, ConnectStep, ConnectStep] {
  const chosen = input.chosen && !input.retained && !input.choosing;
  const choose: ConnectStep = { id: 'choose', state: chosen ? 'done' : 'active' };
  const recognize: ConnectStep = {
    id: 'recognize',
    state: !chosen ? 'upcoming' : input.recognized ? 'done' : 'attention'
  };
  if (chosen && (!input.recognized || input.identificationOnly)) {
    return [choose, recognize, { id: 'result', state: input.disconnected ? 'problem' : 'active' }];
  }
  const settings: ConnectStepState = !chosen
    ? 'upcoming'
    : input.disconnected || input.settings === 'failed' || input.settings === 'closed'
      ? 'problem'
      : input.settings === 'ready'
        ? 'done'
        : 'active';
  return [choose, recognize, { id: 'settings', state: settings }];
}

export type HardwareSessionPhase =
  | 'usb-selected'
  | 'reading'
  | 'ready'
  | 'applying'
  | 'unsupported'
  | 'failed'
  | 'closing'
  | 'closed'
  | DeviceWritePhase;

export function hardwareSessionPhaseLabel(phase: HardwareSessionPhase, locale: 'zh' | 'en'): string {
  const labels: Record<HardwareSessionPhase, readonly [string, string]> = {
    'usb-selected': ['USB 已选择', 'USB selected'],
    reading: ['正在读取设置', 'Reading settings'],
    ready: ['设置读取成功', 'Settings ready'],
    applying: ['正在应用设置', 'Applying settings'],
    checking: ['检查当前设置', 'Checking current settings'],
    sending: ['发送修改', 'Sending changes'],
    verifying: ['回读确认', 'Verifying readback'],
    unsupported: ['当前接口未适配', 'Interface not adapted'],
    failed: ['设置操作未完成', 'Settings operation failed'],
    closing: ['正在关闭设置会话', 'Closing settings session'],
    closed: ['设置会话已关闭', 'Settings session closed']
  };
  return labels[phase][locale === 'en' ? 1 : 0];
}

type ConnectViewInput = Omit<ConnectFlowInput, 'choosing' | 'settings'> & {
  busy: boolean;
  phase: HardwareSessionPhase | null;
};

/** The status line and spinner follow the same steps as the connection panel. */
export function connectView(input: ConnectViewInput, locale: 'zh' | 'en') {
  const { busy, phase, ...flow } = input;
  const steps = connectSteps({
    ...flow,
    choosing: busy && flow.retained,
    settings: phase === 'ready' || phase === 'failed' || phase === 'closed' ? phase : 'working'
  });
  const stage = steps[2].id;
  const label = (zh: string, en: string) => (locale === 'en' ? en : zh);
  const statusText = flow.disconnected
    ? label('已断开', 'Disconnected')
    : flow.retained
      ? busy
        ? label('请在浏览器窗口中选择', 'Pick a device in the browser window')
        : label('资料已保留', 'Details retained')
      : flow.identificationOnly
        ? label('已识别', 'Identified')
        : phase
          ? hardwareSessionPhaseLabel(phase, locale)
          : hardwareSessionPhaseLabel(flow.recognized ? 'usb-selected' : 'unsupported', locale);
  const statusTone =
    flow.disconnected || phase === 'failed'
      ? 'failed'
      : stage === 'result'
        ? flow.recognized
          ? ''
          : 'unsupported'
        : phase === 'ready'
          ? 'connected'
          : '';
  const working =
    !flow.disconnected && (flow.retained ? busy : stage === 'settings' && steps[2].state === 'active');
  return { steps, stage, statusText, statusTone, working };
}

/** The step that carries the live status line: the furthest one reached. */
export function liveStep(steps: readonly ConnectStep[]): ConnectStep {
  return [...steps].reverse().find(step => step.state !== 'upcoming') ?? steps[0];
}

/** Which chooser a click opens. */
export type ChooserMode = 'supported' | 'all' | 'restore' | 'catalog';

/** A panel notice in both languages, with the one action that helps next. */
export type PanelNotice = { zh: string; en: string; action?: 'show-all' | 'catalog' | 'guide' };

/** The supported-devices chooser closed without a choice: the mouse may simply not be listed. */
function notListed(hasDevice: boolean): PanelNotice {
  return hasDevice
    ? {
        zh: '已取消选择，当前设备没有改变。如果列表里没有你要的鼠标，可以显示全部 HID 设备。',
        en: 'Selection cancelled. The current device is unchanged. If the mouse you wanted was not in the list, show all HID devices.',
        action: 'show-all'
      }
    : {
        zh: '未选择设备。如果列表里没有你的鼠标，说明 Driverless 暂时无法设置它；可以显示全部 HID 设备来识别它并贡献资料。',
        en: 'No device chosen. If your mouse was not in the list, Driverless cannot configure it yet. Show all HID devices to identify it and share its details.',
        action: 'show-all'
      };
}

export const NO_WEBHID_NOTICE: PanelNotice = {
  zh: '请在桌面 Chrome 或 Edge 中打开页面，再连接 USB 接收器或数据线。',
  en: 'Open this page in desktop Chrome or Edge, then connect a USB receiver or cable.',
  action: 'guide'
};

/** What to say when the chooser returned no device. `hasDevice`: a device is already on the page. */
export function emptyChoiceNotice(mode: ChooserMode, hasDevice: boolean): PanelNotice {
  if (mode === 'supported') return notListed(hasDevice);
  if (mode === 'restore')
    return {
      zh: '没有已授权的设备。点击「连接鼠标」选择设备。',
      en: 'No authorized devices found. Choose Connect mouse to select one.',
      action: 'guide'
    };
  if (mode === 'catalog')
    return {
      zh: '未选择设备，当前设备资料和目录筛选已保留。',
      en: 'No device was selected. Your device details and catalog filters are unchanged.',
      action: 'catalog'
    };
  return {
    zh: '未选择设备。可以重新连接，或查看使用指南。',
    en: 'No device selected. Try again or check the guide.',
    action: 'guide'
  };
}

/** What to say when opening the chooser or reading its choice failed. */
export function chooserErrorNotice(error: unknown, mode: ChooserMode, hasDevice: boolean): PanelNotice {
  const name = error instanceof Error ? error.name : '';
  // The browser reports a closed chooser as NotFoundError.
  if (name === 'NotFoundError') {
    if (mode === 'supported') return notListed(hasDevice);
    if (mode === 'catalog')
      return {
        zh: '已取消选择，当前设备资料和目录筛选已保留。',
        en: 'Selection cancelled. Your device details and catalog filters are unchanged.',
        action: 'catalog'
      };
    return {
      zh: '已取消选择，设备信息没有改变。',
      en: 'Selection cancelled. Your device details are unchanged.',
      action: 'guide'
    };
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return {
      zh: '浏览器未允许访问设备。请检查本站的 HID 设备权限后重试。',
      en: 'The browser did not allow device access. Check this site’s HID device permissions, then try again.',
      action: 'guide'
    };
  }
  return {
    zh: '连接未完成，请检查设备连接后重试。',
    en: 'Connection did not finish. Check the device connection and try again.',
    action: 'guide'
  };
}

/**
 * Said after a catalog entry's chooser returned a device a driver takes. When
 * no driver takes it, the result card explains instead.
 */
export const CATALOG_MATCH_NOTICE: PanelNotice = {
  zh: '已按所选 USB 编号连接。设备名称和可用设置以实际识别为准，共享接收器可能配对其他型号。',
  en: 'Connected using the selected USB IDs. The device name and available settings come from actual device identification; a shared receiver may be paired with a different model.',
  action: 'catalog'
};
