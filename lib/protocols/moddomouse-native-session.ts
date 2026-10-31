import { matchModdoNativeAdapter, SIZES } from './moddomouse-native-match';
export { MODDO_NATIVE_CANDIDATES, matchModdoNativeAdapter } from './moddomouse-native-match';
import type { HidApi, HidDevice } from '../hid';
import type { DeviceKeyboardBinding } from './settings-types';
import { createHidCloser } from './hid-close';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { MODDO_MOUSE_ACTIONS, MODDO_KEYBOARD_ACTION_ID, MODDO_KEYBOARD_USAGES, MODDO_BUTTON_LABELS, decodeModdoClickRecords, isModdoKeyboardUsage, decodeModdoConfig, decodeModdoIdentity, moddoFeature, patchModdoCanonicalClick, patchModdoConfig, type ModdoConfigPatch } from './moddomouse-codec';
const RATES = [125, 250, 500, 1000];
const CLICK_ACTIONS = ['primary', 'secondary', 'middle', 'backward', 'forward'] as const;
const OWNERS = new WeakMap<object, symbol>();
type Device = HidDevice & { opened: boolean; open(): Promise<void>; close(): Promise<void>;
  receiveFeatureReport(id: number): Promise<DataView>; sendFeatureReport(id: number, data: BufferSource): Promise<void> };
type Snapshot = { identity: Uint8Array; config: Uint8Array; clicks: Uint8Array; expansion: Uint8Array };
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, index) => value === b[index]);
const same = (a: Snapshot, b: Snapshot) => (['identity', 'config', 'clicks', 'expansion'] as const).every(key => sameBytes(a[key], b[key]));
const validDpi = (value: number) => Number.isInteger(value) && value >= 50 && value <= 26000 && value % 50 === 0;
const validAngle = (value: number) => Number.isInteger(value) && value >= -30 && value <= 30;
class ModdoConflict extends Error {}

class ModdoNativeSession extends EventTarget implements MouseSession {
  private readonly token = Symbol('moddomouse-native');
  private readonly aborter = new AbortController();
  private readonly descriptor: string;
  private readonly timeout: number;
  private readonly hidApi?: HidApi;
  private owned = false;
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private failure?: Error;
  private displayed?: Snapshot;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly device: Device, private readonly match: RuntimeAdapterMatch, private readonly options: MouseSessionOptions) {
    super(); this.timeout = options.timeoutMs ?? 1800;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000) throw new Error('Invalid moddoMOUSE timeout.');
    this.descriptor = JSON.stringify(device.collections);
    this.hidApi = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { hid?: HidApi }).hid);
    this.hidApi?.addEventListener('disconnect', this.onUnplug);
  }
  private onUnplug = (event: Event) => { if ((event as Event & { device: HidDevice }).device === this.device) this.end(new Error('moddoMOUSE disconnected.')); };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Explicit confirmation is required for moddoMOUSE reads.');
    if (this.device.vendorId !== this.match.vendorId || this.device.productId !== this.match.productId
      || JSON.stringify(this.device.collections) !== this.descriptor || !matchModdoNativeAdapter(this.device)) throw new Error('moddoMOUSE identity or descriptor changed.');
    if (this.owned && OWNERS.get(this.device) !== this.token) throw new Error('moddoMOUSE ownership changed.');
  }
  private connected(): void { this.check(); if (!this.owned || !this.device.opened) throw new Error('Connect moddoMOUSE before reading.'); }
  private end(error: Error): void {
    if (this.failure) return;
    this.failure = error; this.displayed = undefined; this.aborter.abort();
    this.hidApi?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', { detail: error })); void this.close().catch(() => undefined);
  }
  private close(): Promise<void> {
    this.closer ??= createHidCloser({ device: this.device, ownsDevice: () => this.owned && OWNERS.get(this.device) === this.token,
      opening: () => this.opening, release: () => { if (OWNERS.get(this.device) === this.token) OWNERS.delete(this.device); this.owned = false; },
      timeoutMs: this.timeout, label: 'moddoMOUSE' });
    return this.closer();
  }
  private async io<T>(operation: () => Promise<T>): Promise<T> {
    this.check(); let timer: ReturnType<typeof setTimeout> | undefined; let abort = () => {};
    try {
      const result = await Promise.race([Promise.resolve().then(() => { this.check(); return operation(); }), new Promise<never>((_, reject) => {
        abort = () => reject(this.failure ?? new Error('moddoMOUSE cancelled.'));
        this.aborter.signal.addEventListener('abort', abort, { once: true });
        timer = setTimeout(() => { const error = new Error('moddoMOUSE transport timed out. Reconnect before retrying.'); this.end(error); reject(error); }, this.timeout);
      })]); this.check(); return result;
    } finally { clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort); }
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      try { this.check(); return await operation(); }
      catch (error) { const failure = error instanceof Error ? error : new Error(String(error)); this.displayed = undefined;
        if (!(failure instanceof ModdoConflict)) this.end(failure); throw failure; }
    });
    this.tail = task.catch(() => undefined); return task;
  }
  private async get(id: number): Promise<Uint8Array> {
    this.connected(); const response = await this.io(() => this.device.receiveFeatureReport(id));
    if (!(response instanceof DataView)) throw new Error('Invalid moddoMOUSE feature response.');
    return moddoFeature(response, id, SIZES.get(id));
  }
  private async sample(): Promise<Snapshot> {
    const identity = await this.get(3), info = decodeModdoIdentity(identity);
    if (!info.mousePresent || info.mouseProductCode !== 0xa001 || (info.receiverPresent && info.rxProductCode !== 0xa002)) throw new Error('moddoMOUSE product is absent or outside the reviewed scope.');
    if (identity[22] & 1) throw new Error('moddoMOUSE is sleeping. Wake it before reading configuration.');
    const config = await this.get(2), clicks = await this.get(13), expansion = await this.get(10);
    if (!sameBytes(identity, await this.get(3))) throw new Error('moddoMOUSE full identity changed during reading.');
    decodeModdoConfig(config); return { identity, config, clicks, expansion };
  }
  private async snapshot(): Promise<Snapshot> {
    const first = await this.sample(), last = await this.sample();
    if (!same(first, last)) throw new Error('moddoMOUSE configuration changed during independent reads.');
    return last;
  }
  private state(snapshot: Snapshot): DeviceRuntimeState {
    const info = decodeModdoIdentity(snapshot.identity), config = decodeModdoConfig(snapshot.config);
    // This version bound is a conservative application policy, not proof that
    // every 1.x build/board is compatible. Complete live layouts remain required.
    const writable = info.writeLayoutEligible;
    const dpiKnown = validDpi(config.dpiX) && validDpi(config.dpiY);
    const records = decodeModdoClickRecords(snapshot.clicks);
    const primaryCount = records.filter(record => record.kind === 'mouse' && record.actionId === 'primary').length;
    const optionsFor = (actionId: string): string[] => primaryCount === 0 ? actionId === MODDO_KEYBOARD_ACTION_ID ? ['primary'] : [...new Set([actionId, 'primary'])]
      : actionId === 'primary' && primaryCount === 1 ? ['primary']
      : [...MODDO_MOUSE_ACTIONS.map(action => action.id), MODDO_KEYBOARD_ACTION_ID];
    const buttons = records.flatMap((record, index) => record.kind === 'mouse' ? [{ id: index + 1,
      current: MODDO_MOUSE_ACTIONS.findIndex(action => action.id === record.actionId) + 1,
      options: optionsFor(record.actionId).filter(id => id !== MODDO_KEYBOARD_ACTION_ID).map(id => MODDO_MOUSE_ACTIONS.findIndex(action => action.id === id) + 1) }] : []);
    const actionButtons = records.map((record, index) => ({ id: index + 1, label: { ...MODDO_BUTTON_LABELS[index] },
      current: record.kind === 'mouse' ? record.actionId : record.kind === 'keyboard' ? MODDO_KEYBOARD_ACTION_ID : `raw:${record.bytes.map(byte => byte.toString(16).padStart(2, '0')).join('')}`,
      options: record.kind === 'raw' ? [] : optionsFor(record.kind === 'mouse' ? record.actionId : MODDO_KEYBOARD_ACTION_ID),
      ...(record.kind === 'keyboard' ? { keyboard: { usage: record.usage, modifiers: record.modifiers } } : {}),
    }));
    const groups: NonNullable<DeviceRuntimeState['settingGroups']> = [];
    if (writable && dpiKnown) groups.push({ id: 'moddo-dpi-axes', label: { zh: '独立 X/Y DPI', en: 'Independent X/Y DPI' }, section: 'performance', fields: [
      { key: 'x', label: { zh: 'X 轴 DPI', en: 'X DPI' }, kind: 'number', current: config.dpiX, min: 50, max: 26000, step: 50 },
      { key: 'y', label: { zh: 'Y 轴 DPI', en: 'Y DPI' }, kind: 'number', current: config.dpiY, min: 50, max: 26000, step: 50 },
    ] });
    if (writable) groups.push({ id: 'moddo-axis-transform', label: { zh: '指针方向', en: 'Pointer direction' }, section: 'performance', fields: [
      { key: 'invertX', label: { zh: '反转 X 轴', en: 'Invert X' }, kind: 'boolean', current: Number(config.invertX) },
      { key: 'invertY', label: { zh: '反转 Y 轴', en: 'Invert Y' }, kind: 'boolean', current: Number(config.invertY) },
      { key: 'swapXY', label: { zh: '交换 X/Y 轴', en: 'Swap X/Y' }, kind: 'boolean', current: Number(config.swapXY) },
    ] });
    if (writable && info.mouseVersion[1] >= 2) groups.push({ id: 'moddo-sleep-timeout', label: { zh: '休眠超时', en: 'Sleep Timeout' }, section: 'power',
      description: { zh: '单位：分钟。0 关闭深度休眠；固件需为 1.2.0 或更高。', en: 'Minutes. Zero disables deep sleep. Requires mouse firmware 1.2.0 or later.' },
      fields: [{ key: 'minutes', label: { zh: '分钟（0 为关闭）', en: 'Minutes (0 = Off)' }, kind: 'number', current: config.deepSleepTimeout, min: 0, max: 255, step: 1 }] });
    return { adapterId: 'moddomouse-config', model: 'moddoMOUSE', protocolVersion: `moddoHUB / mouse ${info.mouseVersion.join('.')}`,
      connection: 'unknown', settingsTarget: Array.from(snapshot.identity).join('-'), hardwareVerified: false,
      writeMode: writable ? 'experimental-device' : 'read-only',
      ...(writable && dpiKnown ? { dpi: { current: config.dpiX, min: 50, max: 26000, step: 50, axes: config.dpiX === config.dpiY ? 'xy' as const : 'x' as const } } : {}),
      ...(writable && RATES.includes(config.polling) ? { pollingRate: { current: config.polling, options: [...RATES] } } : {}),
      ...(writable && [1, 2].includes(config.lift) ? { liftOffDistance: { current: config.lift, options: [1, 2] } } : {}),
      ...(writable && validAngle(config.angle) ? { angleTuning: { current: config.angle, min: -30, max: 30, step: 1 } } : {}),
      ...(groups.length ? { settingGroups: groups } : {}),
      ...(writable && buttons.length ? { buttonMappings: { buttons } } : {}),
      ...(writable ? { buttonActions: { actions: [...MODDO_MOUSE_ACTIONS.map(action => ({ id: action.id, label: { ...action.label }, category: 'mouse' as const })),
        { id: MODDO_KEYBOARD_ACTION_ID, label: { zh: '键盘按键 / 组合键', en: 'Keyboard key / shortcut' }, category: 'keyboard' as const }],
        keyboard: { actionId: MODDO_KEYBOARD_ACTION_ID, usages: MODDO_KEYBOARD_USAGES.map(key => ({ usage: key.usage, label: { ...key.label } })),
          modifierMask: 255, modifierLabels: { 1: { zh: '左 Ctrl', en: 'Left Ctrl' }, 2: { zh: '左 Shift', en: 'Left Shift' },
            4: { zh: '左 Alt', en: 'Left Alt' }, 8: { zh: '左 Meta', en: 'Left Meta' },
            16: { zh: '右 Ctrl', en: 'Right Ctrl' }, 32: { zh: '右 Shift', en: 'Right Shift' },
            64: { zh: '右 Alt', en: 'Right Alt' }, 128: { zh: '右 Meta', en: 'Right Meta' } } },
        buttons: actionButtons } } : {}),
      telemetry: { firmware: info.mouseVersion.join('.'), ...(dpiKnown ? { dpiX: config.dpiX, dpiY: config.dpiY } : {}),
        ...(RATES.includes(config.polling) ? { pollingRateHz: config.polling } : {}) },
      featureIssues: [{ feature: 'sensor', kind: 'limitation', label: { zh: 'USB 编号不区分接收器角色；1.x 固件仅为保守编辑范围，尚未实机验证。', en: 'USB IDs do not identify receiver roles. The 1.x edit bound is a conservative policy; hardware remains unverified.' },
        message: 'Exact observed report layouts and product identities are required; firmware and board compatibility remain unverified.' }],
    };
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.connected(); this.displayed = structuredClone(snapshot); const state = this.state(snapshot);
    this.dispatchEvent(new CustomEvent('statechange', { detail: structuredClone(state) })); this.connected(); return structuredClone(state);
  }
  connect(): Promise<DeviceRuntimeState> { return this.enqueue(async () => {
    if (!this.owned) { if (this.device.opened || OWNERS.has(this.device)) throw new Error('moddoMOUSE is already open or opening.');
      OWNERS.set(this.device, this.token); this.owned = true; await this.io(() => { this.opening = this.device.open(); return this.opening; }); }
    return this.publish(await this.snapshot());
  }); }
  read(): Promise<DeviceRuntimeState> { return this.enqueue(async () => this.publish(await this.snapshot())); }
  private editImage(key: 'config' | 'clicks', consent: { confirm: true } | undefined, prepare: (snapshot: Snapshot, state: DeviceRuntimeState) => Uint8Array): Promise<DeviceRuntimeState> {
    let confirmed: boolean;
    try { confirmed = consent?.confirm === true; } catch (error) { return Promise.reject(error); }
    if (!confirmed) return Promise.reject(new Error('Every moddoMOUSE write requires explicit confirmation.'));
    if (!this.displayed) return Promise.reject(new Error('Read moddoMOUSE before writing.'));
    const displayed = structuredClone(this.displayed); let next: Uint8Array;
    try { const state = this.state(displayed); if (state.writeMode === 'read-only') throw new Error('This moddoMOUSE identity layout is read-only.');
      next = prepare(displayed, state); } catch (error) { return Promise.reject(error); }
    return this.enqueue(async () => {
      if (!this.displayed || !same(displayed, this.displayed)) throw new ModdoConflict('moddoMOUSE displayed settings are stale. Refresh before writing.');
      const current = await this.snapshot();
      if (!same(displayed, current)) throw new ModdoConflict('moddoMOUSE settings or identity changed. Refresh before writing.');
      if (sameBytes(current[key], next)) return this.publish(current);
      await this.io(() => this.device.sendFeatureReport(key === 'config' ? 2 : 13, next.slice()));
      const observed = await this.snapshot(), expected = { ...current, [key]: next };
      if (!same(expected, observed)) throw new Error('moddoMOUSE write readback mismatch. Reconnect to inspect; no retry or rollback was sent.');
      return this.publish(observed);
    });
  }
  private edit(consent: { confirm: true } | undefined, prepare: (snapshot: Snapshot, state: DeviceRuntimeState) => ModdoConfigPatch): Promise<DeviceRuntimeState> {
    return this.editImage('config', consent, (snapshot, state) => patchModdoConfig(snapshot.config, prepare(snapshot, state)));
  }
  setButtonMapping(button: number, action: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.editImage('clicks', consent, (snapshot, state) => {
      const row = state.buttonMappings?.buttons.find(candidate => candidate.id === button);
      if (!Number.isInteger(button) || !Number.isInteger(action) || !row?.options.includes(action)) throw new Error('Unsupported moddoMOUSE mouse action. Keep at least one primary click.');
      return patchModdoCanonicalClick(snapshot.clicks, button - 1, { kind: 'mouse', button: CLICK_ACTIONS[action - 1] });
    });
  }
  setButtonAction(button: number, actionId: string, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.editImage('clicks', consent, (snapshot, state) => {
      const row = state.buttonActions?.buttons.find(candidate => candidate.id === button);
      if (!Number.isInteger(button) || !row?.options.includes(actionId) || !MODDO_MOUSE_ACTIONS.some(action => action.id === actionId))
        throw new Error('Unsupported moddoMOUSE mouse action. Keep at least one primary click.');
      return patchModdoCanonicalClick(snapshot.clicks, button - 1, { kind: 'mouse', button: actionId as 'primary' | 'secondary' | 'middle' | 'backward' | 'forward' });
    });
  }
  setKeyboardBinding(button: number, binding: DeviceKeyboardBinding, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    try {
      if (consent?.confirm !== true) throw new Error('Every moddoMOUSE write requires explicit confirmation.');
      if (!binding || typeof binding !== 'object' || Array.isArray(binding) || Object.getPrototypeOf(binding) !== Object.prototype
        || Object.keys(binding).length !== 2 || !Object.hasOwn(binding, 'usage') || !Object.hasOwn(binding, 'modifiers'))
        throw new Error('Unsupported moddoMOUSE keyboard binding.');
      // Capture accessors once before validation or queueing.
      const captured = { usage: binding.usage, modifiers: binding.modifiers };
      if (!isModdoKeyboardUsage(captured.usage) || !Number.isInteger(captured.modifiers) || captured.modifiers < 0 || captured.modifiers > 255)
        throw new Error('Unsupported moddoMOUSE keyboard binding.');
      return this.editImage('clicks', { confirm: true }, (snapshot, state) => {
        const row = state.buttonActions?.buttons.find(candidate => candidate.id === button);
        if (!Number.isInteger(button) || !row) throw new Error('Unsupported moddoMOUSE keyboard target.');
        const record = decodeModdoClickRecords(snapshot.clicks)[button - 1];
        if (record.kind === 'raw') throw new Error('Unreviewed moddoMOUSE button mapping.');
        if (record.kind === 'keyboard' && record.usage === captured.usage && record.modifiers === captured.modifiers) return snapshot.clicks.slice();
        if (!row.options.includes(MODDO_KEYBOARD_ACTION_ID))
          throw new Error('Unsupported moddoMOUSE keyboard target. Keep at least one primary click.');
        return patchModdoCanonicalClick(snapshot.clicks, button - 1, { kind: 'key', ...captured });
      });
    } catch (error) { return Promise.reject(error); }
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> { return this.edit(consent, (snapshot, state) => {
    if (!state.dpi || !validDpi(value)) throw new Error('Unsupported moddoMOUSE DPI.');
    const old = decodeModdoConfig(snapshot.config); return { dpiX: value, ...(old.dpiX === old.dpiY ? { dpiY: value } : {}) };
  }); }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> { return this.edit(consent, (_snapshot, state) => {
    if (!state.pollingRate?.options.includes(value)) throw new Error('Unsupported moddoMOUSE polling rate.'); return { polling: value };
  }); }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> { return this.edit(consent, (_snapshot, state) => {
    if (!state.liftOffDistance?.options.includes(value)) throw new Error('Unsupported moddoMOUSE lift-off distance.'); return { lift: value };
  }); }
  setAngleTuning(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> { return this.edit(consent, (_snapshot, state) => {
    if (!state.angleTuning || !validAngle(value)) throw new Error('Unsupported moddoMOUSE angle.'); return { angle: value };
  }); }
  setSettingGroup(id: string, values: Record<string, number>, consent?: { confirm: true }): Promise<DeviceRuntimeState> { return this.edit(consent, (_snapshot, state) => {
    const group = state.settingGroups?.find(row => row.id === id);
    if (!group || !values || typeof values !== 'object' || Array.isArray(values) || Object.getPrototypeOf(values) !== Object.prototype || Object.keys(values).length !== group.fields.length
      || !group.fields.every(field => Object.hasOwn(values, field.key))) throw new Error('Invalid moddoMOUSE setting group.');
    const captured = Object.fromEntries(group.fields.map(field => [field.key, values[field.key]]));
    if (id === 'moddo-dpi-axes') { if (!validDpi(captured.x) || !validDpi(captured.y)) throw new Error('Unsupported moddoMOUSE X/Y DPI.'); return { dpiX: captured.x, dpiY: captured.y }; }
    if (id === 'moddo-sleep-timeout') {
      if (!Number.isInteger(captured.minutes) || captured.minutes < 0 || captured.minutes > 255) throw new Error('Unsupported moddoMOUSE Sleep Timeout.');
      return { deepSleepTimeout: captured.minutes };
    }
    if (id !== 'moddo-axis-transform' || !Object.values(captured).every(value => value === 0 || value === 1)) throw new Error('Invalid moddoMOUSE axis transform.');
    return { invertX: !!captured.invertX, invertY: !!captured.invertY, swapXY: !!captured.swapXY };
  }); }
  cancel(): void { this.end(new Error('moddoMOUSE session cancelled.')); }
  async disconnect(): Promise<void> { this.cancel(); await this.close(); }
}
export function createModdoNativeSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchModdoNativeAdapter(device), endpoint = device as Device;
  if (!match || !['open', 'close', 'receiveFeatureReport', 'sendFeatureReport'].every(key => typeof endpoint[key as keyof Device] === 'function')) throw new Error('No reviewed moddoMOUSE configuration interface.');
  return new ModdoNativeSession(endpoint, match, { ...options });
}
