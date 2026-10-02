// Independent encoding of the vendor's X11 fields. No vendor implementation is imported.
// Source offsets and limitations: docs/reverse-engineering/ksnake-x11-implementation-20260909.md.
export const KSNAKE_DPI = Object.freeze({ min: 200, max: 12000, step: 100 });
export const KSNAKE_RATES = Object.freeze([125, 250, 500, 1000]);
export type KsnakeRead = 'config' | 'battery' | 'firmware' | 'buttons';
export interface KsnakeConfig {
  raw: Uint8Array;
  lightMode: number;
  rate: number;
  stageCount: number;
  activeStage: number;
  /** All six stored values, including disabled stages. */
  stages: number[];
  scroll: number;
  lod: number;
  sensor: number;
  debounce: number;
  sleep: number;
  highspeed: number;
  wake: number;
  moveLight: number;
}
export type KsnakeButton = [number, number, number, number];
export interface KsnakeButtons {
  raw: Uint8Array;
  bindings: KsnakeButton[];
}

const READ_HEADERS: Record<KsnakeRead, readonly number[]> = {
  config: [0x55, 0x0e, 0xa5, 0x0b, 0x2f, 1, 1],
  battery: [0x55, 0x30, 0xa5, 0x0b, 0x2e, 1, 1],
  firmware: [0x55, 0x03],
  buttons: [0x55, 0x08, 0xa5, 0x0b, 0x20]
};
export function encodeKsnakeRead(operation: KsnakeRead): Uint8Array<ArrayBuffer> {
  if (!Object.hasOwn(READ_HEADERS, operation)) throw new Error('Unknown K-snake read.');
  const bytes = new Uint8Array(64);
  bytes.set(READ_HEADERS[operation]);
  return bytes;
}

/** These unsolicited notification headers are present in the vendor listener. */
export function isKsnakeNotification(bytes: Uint8Array): boolean {
  return (bytes[0] === 0xaa && [0xfa, 0xed].includes(bytes[1])) || (bytes[0] === 0x13 && bytes[1] === 0xe2);
}
function body(view: DataView, min: number): Uint8Array {
  if (!(view instanceof DataView) || view.byteLength < min || view.byteLength > 64)
    throw new Error('Invalid K-snake reply length.');
  const bytes = Uint8Array.from(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  if (isKsnakeNotification(bytes))
    throw new Error('K-snake asynchronous notification is not a settings reply.');
  return bytes;
}
export function decodeKsnakeConfig(view: DataView): KsnakeConfig {
  const raw = body(view, 56),
    count = raw[11],
    active = raw[12],
    rate = KSNAKE_RATES[raw[10] - 1];
  if (!rate || count < 1 || count > 6 || active < 1 || active > count)
    throw new Error('Invalid K-snake configuration fields.');
  const stages = Array.from({ length: 6 }, (_, index) => raw[13 + 2 * index] | (raw[14 + 2 * index] << 8));
  if (stages.slice(0, count).some(value => value < KSNAKE_DPI.min || value > KSNAKE_DPI.max))
    throw new Error('K-snake returned an unreadable DPI stage.');
  return {
    raw,
    lightMode: raw[9],
    rate,
    stageCount: count,
    activeStage: active,
    stages,
    scroll: raw[48],
    lod: raw[49],
    sensor: raw[50],
    debounce: raw[51],
    sleep: raw[52],
    highspeed: raw[53],
    wake: raw[55] & 15,
    moveLight: raw[55] >> 4
  };
}
export function ksnakeConfigurationKey(config: KsnakeConfig): string {
  return JSON.stringify([
    config.lightMode,
    config.rate,
    config.stageCount,
    config.activeStage,
    config.stages,
    config.scroll,
    config.lod,
    config.sensor,
    config.debounce,
    config.sleep,
    config.highspeed,
    config.wake,
    config.moveLight
  ]);
}
export function validKsnakeDpi(value: number): boolean {
  return (
    Number.isInteger(value) &&
    value >= KSNAKE_DPI.min &&
    value <= KSNAKE_DPI.max &&
    value % KSNAKE_DPI.step === 0
  );
}
export function encodeKsnakeConfig(config: KsnakeConfig): Uint8Array<ArrayBuffer> {
  if (
    !config ||
    !KSNAKE_RATES.includes(config.rate) ||
    !Number.isInteger(config.stageCount) ||
    config.stageCount < 1 ||
    config.stageCount > 6 ||
    !Number.isInteger(config.activeStage) ||
    config.activeStage < 1 ||
    config.activeStage > config.stageCount ||
    !Array.isArray(config.stages) ||
    config.stages.length !== 6 ||
    Array.from(config.stages).some(value => !Number.isInteger(value) || value < 0 || value > 65535) ||
    config.stages.slice(0, config.stageCount).some(value => value < KSNAKE_DPI.min || value > KSNAKE_DPI.max)
  )
    throw new Error('Invalid K-snake configuration.');
  for (const value of [
    config.lightMode,
    config.scroll,
    config.lod,
    config.sensor,
    config.debounce,
    config.sleep,
    config.highspeed
  ])
    if (!Number.isInteger(value) || value < 0 || value > 255)
      throw new Error('Invalid K-snake setting byte.');
  if (![config.wake, config.moveLight].every(value => Number.isInteger(value) && value >= 0 && value <= 15))
    throw new Error('Invalid K-snake lighting flags.');
  const bytes = new Uint8Array(64);
  bytes.set([0x55, 0x0f, 0xae, 0x0a, 0x2f, 1, 1]);
  bytes.set(
    [config.lightMode, KSNAKE_RATES.indexOf(config.rate) + 1, config.stageCount, config.activeStage],
    9
  );
  const view = new DataView(bytes.buffer);
  config.stages.forEach((value, index) => view.setUint16(13 + 2 * index, value, true));
  bytes.set(
    [
      config.scroll,
      config.lod,
      config.sensor,
      config.debounce,
      config.sleep,
      config.highspeed,
      (config.wake << 4) | config.moveLight
    ],
    48
  );
  return bytes;
}
export function decodeKsnakeBattery(view: DataView): { percent: number; charging: boolean } {
  const raw = body(view, 10);
  if (raw[8] > 100 || raw[9] > 1) throw new Error('Invalid K-snake battery reply.'); // value: battery percent and the charging flag are values
  return { percent: raw[8], charging: raw[9] === 1 };
}
export function decodeKsnakeFirmware(view: DataView): string {
  const raw = body(view, 26),
    digits = raw.slice(23, 26);
  if (digits.some(value => value < 48 || value > 57)) throw new Error('Invalid K-snake firmware reply.');
  return [...digits].map(value => String.fromCharCode(value)).join('.');
}
export function decodeKsnakeButtons(view: DataView): KsnakeButtons {
  const raw = body(view, 36),
    bindings = Array.from(
      { length: 7 },
      (_, index) => [...raw.slice(8 + 4 * index, 12 + 4 * index)] as KsnakeButton
    );
  if (bindings.some(binding => binding[0] === 0 || binding[0] === 255))
    throw new Error('Invalid K-snake button map.');
  return { raw, bindings };
}
export function ksnakeButtonsKey(map: KsnakeButtons): string {
  return JSON.stringify(map.bindings);
}
export function ksnakeScrollIsFixed(map: KsnakeButtons): boolean {
  return JSON.stringify(map.bindings[6]) === '[33,56,1,0]';
}
export function ksnakeButtonEditKeepsLeftClick(
  map: KsnakeButtons,
  button: number,
  binding: KsnakeButton
): boolean {
  return map.bindings.slice(0, 6).some((slot, index) => {
    const after = index === button - 1 ? binding : slot;
    return after.length === 4 && after[0] === 32 && after[1] === 1 && after[2] === 0 && after[3] === 0;
  });
}
export function encodeKsnakeButtons(
  map: KsnakeButtons,
  button: number,
  binding: KsnakeButton
): Uint8Array<ArrayBuffer> {
  if (
    !map ||
    !Array.isArray(map.bindings) ||
    map.bindings.length !== 7 ||
    !ksnakeScrollIsFixed(map) ||
    !Number.isInteger(button) ||
    button < 2 ||
    button > 6
  )
    throw new Error('K-snake button is not editable.');
  if (
    Array.from(map.bindings).some(
      slot =>
        !Array.isArray(slot) ||
        slot.length !== 4 ||
        Array.from(slot).some(value => !Number.isInteger(value) || value < 0 || value > 255)
    )
  )
    throw new Error('Invalid K-snake button bytes.');
  const bindings = map.bindings.slice(0, 6).map(value => [...value]);
  bindings[button - 1] = [...binding];
  if (
    bindings.some(
      slot => slot.length !== 4 || slot.some(value => !Number.isInteger(value) || value < 0 || value > 255)
    )
  )
    throw new Error('Invalid K-snake button bytes.');
  if (!ksnakeButtonEditKeepsLeftClick(map, button, binding))
    throw new Error('Keep at least one K-snake left-click binding.');
  const bytes = new Uint8Array(64);
  bytes.set([0x55, 0x09, 0xa5, 0x22, 0x20]);
  bindings.forEach((slot, index) => bytes.set(slot, 8 + 4 * index));
  bytes.set([33, 56, 1, 0, 33, 56, 255, 0], 32);
  return bytes;
}
const action = (
  id: string,
  zh: string,
  en: string,
  category: 'mouse' | 'dpi' | 'media',
  bytes: KsnakeButton
) => ({ id, label: { zh, en }, category, bytes });
export const KSNAKE_BUTTON_ACTIONS = Object.freeze([
  action('left', '左键', 'Left click', 'mouse', [32, 1, 0, 0]),
  action('right', '右键', 'Right click', 'mouse', [32, 2, 0, 0]),
  action('middle', '中键', 'Middle click', 'mouse', [32, 4, 0, 0]),
  action('back', '后退', 'Back', 'mouse', [32, 8, 0, 0]),
  action('forward', '前进', 'Forward', 'mouse', [32, 16, 0, 0]),
  action('disabled', '禁用', 'Disabled', 'mouse', [32, 0, 0, 0]),
  action('dpi-cycle', '切换 DPI', 'Cycle DPI', 'dpi', [33, 85, 0, 0]),
  action('scroll-up', '向上滚动', 'Scroll up', 'mouse', [33, 56, 1, 0]),
  action('scroll-down', '向下滚动', 'Scroll down', 'mouse', [33, 56, 255, 0]),
  action('volume-up', '增大音量', 'Volume up', 'media', [48, 233, 0, 0]),
  action('volume-down', '减小音量', 'Volume down', 'media', [48, 234, 0, 0]),
  action('mute', '静音', 'Mute', 'media', [48, 226, 0, 0]),
  action('play-pause', '播放 / 暂停', 'Play / Pause', 'media', [48, 205, 0, 0]),
  action('previous', '上一曲', 'Previous track', 'media', [48, 182, 0, 0]),
  action('next', '下一曲', 'Next track', 'media', [48, 181, 0, 0])
]);
export function ksnakeActionId(binding: KsnakeButton): string {
  return (
    KSNAKE_BUTTON_ACTIONS.find(action => action.bytes.every((value, index) => value === binding[index]))
      ?.id ?? `custom-${binding.join('-')}`
  );
}
