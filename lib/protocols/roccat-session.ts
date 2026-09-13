import type {HidApi, HidCollection, HidDevice, HidReport} from '../hid';
import type {DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch} from './runtime';
import {createHidCloser} from './hid-close';
import {ROCCAT_CANDIDATES, ROCCAT_DEVICE_SOURCE, ROCCAT_FEATURE_BYTES, ROCCAT_SOURCE} from './roccat-candidates';
import {decodeRoccatSettings, patchRoccatSettings, roccatFeature, roccatProfile, roccatStatus,
  ROCCAT_POLLING_RATES, type RoccatChange} from './roccat-codec';

interface FeatureDevice extends HidDevice {
  opened: boolean;
  open(): Promise<void>;
  close(): Promise<void>;
  sendFeatureReport(id: number, data: BufferSource): Promise<void>;
  receiveFeatureReport(id: number): Promise<DataView>;
}
export interface RoccatSessionOptions extends MouseSessionOptions {pollIntervalMs?: number; busyDelayMs?: number}

function reportBytes(report: HidReport): number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
  let bits = 0;
  for (const item of report.items) {
    if (!item || !Number.isInteger(item.reportSize) || !Number.isInteger(item.reportCount)
      || item.reportSize < 1 || item.reportSize > 32 || item.reportCount < 1 || item.reportCount > 1024) return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits / 8;
}

export function matchRoccatAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = device && ROCCAT_CANDIDATES.find(row => row.vendorId === device.vendorId && row.productId === device.productId);
  if (!candidate || !Array.isArray(device.collections) || device.collections.length > 64) return null;
  const seen = new Set<HidCollection>(), found = new Set<number>();
  const queue = device.collections.map(collection => ({collection, depth: 0, protectedParent: false}));
  while (queue.length) {
    const {collection, depth, protectedParent} = queue.shift()!;
    if (!collection || seen.has(collection) || seen.size >= 64 || depth > 8 || !Array.isArray(collection.children)
      || !Array.isArray(collection.featureReports) || !Number.isInteger(collection.usagePage)
      || collection.usagePage < 0 || collection.usagePage > 65535 || !Number.isInteger(collection.usage)
      || collection.usage < 0 || collection.usage > 65535) return null;
    seen.add(collection);
    const protectedCollection = protectedParent || collection.usagePage < 0xff00;
    for (const report of collection.featureReports) {
      if (!report || !Number.isInteger(report.reportId)) return null;
      if (!Object.hasOwn(ROCCAT_FEATURE_BYTES, report.reportId)) continue;
      if (protectedCollection || found.has(report.reportId) || reportBytes(report) !== ROCCAT_FEATURE_BYTES[report.reportId]) return null;
      found.add(report.reportId);
    }
    queue.push(...collection.children.map(child => ({collection: child, depth: depth + 1, protectedParent: protectedCollection})));
  }
  return found.size === 3 ? {adapterId: 'roccat-kone-emp-config', ...candidate, writeMode: 'experimental-device',
    hardwareVerified: false, evidence: [ROCCAT_SOURCE, ROCCAT_DEVICE_SOURCE]} : null;
}

const owners = new WeakMap<object, symbol>();
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, index) => value === b[index]);
class StaleRoccatSettings extends Error {}

class RoccatSession extends EventTarget implements MouseSession {
  private readonly owner = Symbol('roccat');
  private readonly aborter = new AbortController();
  private readonly timeout: number;
  private readonly interval: number;
  private readonly busyDelay: number;
  private readonly api?: HidApi;
  private owned = false;
  private opening?: Promise<void>;
  private closer?: () => Promise<void>;
  private failure?: Error;
  private displayed?: Uint8Array<ArrayBuffer>;
  private refreshRequired = false;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly device: FeatureDevice, private readonly options: RoccatSessionOptions) {
    super();
    this.timeout = options.timeoutMs ?? 1500;
    this.interval = options.pollIntervalMs ?? 10;
    this.busyDelay = options.busyDelayMs ?? 100;
    if (!Number.isInteger(this.timeout) || this.timeout < 20 || this.timeout > 10000
      || !Number.isInteger(this.interval) || this.interval < 0 || this.interval > 1000
      || !Number.isInteger(this.busyDelay) || this.busyDelay < 0 || this.busyDelay > 1000) throw new Error('Invalid ROCCAT timing.');
    this.api = options.hidApi ?? (typeof navigator === 'undefined' ? undefined : (navigator as Navigator & {hid?: HidApi}).hid);
    this.api?.addEventListener('disconnect', this.onUnplug);
  }

  private onUnplug = (event: Event): void => {
    if ((event as Event & {device: HidDevice}).device === this.device) this.end(new Error('ROCCAT mouse disconnected.'));
  };
  private check(): void {
    if (this.failure) throw this.failure;
    if (this.options.confirmRead !== true) throw new Error('Confirm ROCCAT reads first.');
    if (!matchRoccatAdapter(this.device)) throw new Error('ROCCAT identity or configuration interface changed.');
    if (this.owned && owners.get(this.device) !== this.owner) throw new Error('ROCCAT device ownership changed.');
  }
  private connected(): void {
    this.check();
    if (!this.owned || !this.device.opened) throw new Error('Connect the ROCCAT mouse first.');
  }
  private end(error: Error): void {
    if (this.failure) return;
    this.failure = error; this.displayed = undefined; this.aborter.abort();
    this.api?.removeEventListener('disconnect', this.onUnplug);
    this.dispatchEvent(new CustomEvent('disconnect', {detail: error}));
    void this.close().catch(() => undefined);
  }
  private close(): Promise<void> {
    this.closer ??= createHidCloser({device: this.device, ownsDevice: () => this.owned && owners.get(this.device) === this.owner,
      opening: () => this.opening, release: () => {if (owners.get(this.device) === this.owner) owners.delete(this.device); this.owned = false;},
      timeoutMs: this.timeout, label: 'ROCCAT'});
    return this.closer();
  }
  private async io<T>(operation: () => Promise<T>): Promise<T> {
    this.check();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let abort = () => {};
    try {
      const result = await Promise.race([Promise.resolve().then(() => {this.check(); return operation();}), new Promise<never>((_, reject) => {
        abort = () => reject(this.failure ?? new Error('ROCCAT communication cancelled.'));
        this.aborter.signal.addEventListener('abort', abort, {once: true});
        timer = setTimeout(() => {const error = new Error('ROCCAT communication timed out.'); this.end(error); reject(error);}, this.timeout);
      })]);
      this.check(); return result;
    } finally {clearTimeout(timer); this.aborter.signal.removeEventListener('abort', abort);}
  }
  private async delay(ms: number): Promise<void> {
    this.check();
    await new Promise<void>((resolve, reject) => {
      const abort = () => {clearTimeout(timer); reject(this.failure ?? new Error('ROCCAT communication cancelled.'));};
      const timer = setTimeout(() => {this.aborter.signal.removeEventListener('abort', abort); resolve();}, ms);
      this.aborter.signal.addEventListener('abort', abort, {once: true});
    });
    this.check();
  }
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const task = this.tail.then(async () => {
      try {this.check(); return await operation();}
      catch (error) {
        const failure = error instanceof Error ? error : new Error(String(error));
        if (failure instanceof StaleRoccatSettings) this.refreshRequired = true;
        else this.end(failure);
        throw failure;
      }
    });
    this.tail = task.catch(() => undefined); return task;
  }
  private async feature(id: number): Promise<Uint8Array<ArrayBuffer>> {
    this.connected();
    return roccatFeature(await this.io(() => this.device.receiveFeatureReport(id)), id, ROCCAT_FEATURE_BYTES[id]);
  }
  private async ready(): Promise<void> {
    await this.delay(this.interval);
    for (let attempt = 0; attempt < 10; attempt++) {
      const status = roccatStatus(await this.feature(4));
      if (status === 1) return;
      if (status === 2) throw new Error('ROCCAT rejected the configuration request.');
      await this.delay(status === 3 ? this.busyDelay : this.interval);
    }
    throw new Error('ROCCAT remained busy after ten status reads.');
  }
  private async once(): Promise<Uint8Array<ArrayBuffer>> {
    const profile = roccatProfile(await this.feature(5));
    // This selects a read bank, not the active profile or a persistent setting.
    await this.io(() => this.device.sendFeatureReport(4, Uint8Array.of(profile, 0x80)));
    await this.ready();
    const settings = await this.feature(6);
    decodeRoccatSettings(settings, profile);
    if (roccatProfile(await this.feature(5)) !== profile) throw new Error('ROCCAT active profile changed during the read.');
    return settings;
  }
  private async snapshot(): Promise<Uint8Array<ArrayBuffer>> {
    const first = await this.once(), second = await this.once();
    if (!same(first, second)) throw new Error('ROCCAT settings changed during the read.');
    return second;
  }
  private state(bytes: Uint8Array): DeviceRuntimeState {
    const settings = decodeRoccatSettings(bytes);
    const editableStages = settings.stages.map((_, index) => index + 1).filter(stage => settings.enabledMask & (1 << (stage - 1)));
    const stageAxes = Object.fromEntries(editableStages.map(stage => [stage, settings.stages[stage - 1].x === settings.stages[stage - 1].y ? 'xy' as const : 'x' as const]));
    const current = settings.stages[settings.active];
    return {adapterId: 'roccat-kone-emp-config', model: 'ROCCAT Kone EMP', protocolVersion: 'Kone EMP Feature 4/5/6', connection: 'wired',
      settingsTarget: `Profile ${settings.profile + 1}`, hardwareVerified: false, writeMode: 'experimental-device',
      dpi: {current: current.x, min: 100, max: 12000, step: 100, editableStages, axes: stageAxes[settings.active + 1], stageAxes},
      activeDpiStage: {current: settings.active + 1, options: editableStages},
      pollingRate: {current: settings.pollingRate, options: [...ROCCAT_POLLING_RATES]},
      telemetry: {activeProfile: settings.profile + 1, dpiX: current.x, dpiY: current.y, dpiStages: settings.stages,
        activeStage: settings.active + 1, pollingRateHz: settings.pollingRate}};
  }
  private publish(bytes: Uint8Array<ArrayBuffer>): DeviceRuntimeState {
    this.displayed = bytes.slice(); this.refreshRequired = false;
    const state = this.state(bytes);
    this.dispatchEvent(new CustomEvent('statechange', {detail: state})); return state;
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) {
        if (owners.has(this.device) || this.device.opened) throw new Error('ROCCAT device is already in use.');
        owners.set(this.device, this.owner); this.owned = true;
        this.opening = Promise.resolve().then(() => this.device.open());
        await this.io(() => this.opening!);
      }
      this.connected(); return this.publish(await this.snapshot());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {this.connected(); return this.publish(await this.snapshot());});
  }
  private mutate(change: RoccatChange, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    let before: Uint8Array<ArrayBuffer>, expected: Uint8Array<ArrayBuffer>;
    try {
      this.connected();
      if (consent?.confirm !== true) throw new Error('Confirm the ROCCAT settings change first.');
      if (!this.displayed || this.refreshRequired) throw new Error('Refresh ROCCAT settings before editing.');
      before = this.displayed.slice(); expected = patchRoccatSettings(before, change);
    } catch (error) {return Promise.reject(error);}
    return this.enqueue(async () => {
      if (this.refreshRequired || !this.displayed || !same(this.displayed, before)) throw new StaleRoccatSettings('ROCCAT displayed settings changed; refresh before editing.');
      const current = await this.snapshot();
      if (!same(current, before)) throw new StaleRoccatSettings('ROCCAT settings changed on the device; refresh before editing.');
      if (same(current, expected)) return this.state(current);
      // One settings SET only. Ready status is not an acknowledgment of its contents.
      await this.io(() => this.device.sendFeatureReport(6, expected.slice(1)));
      await this.ready();
      const after = await this.snapshot();
      if (!same(after, expected)) throw new Error('ROCCAT did not confirm the exact settings change. Reconnect and inspect the current profile.');
      return this.publish(after);
    });
  }
  setDpi(value: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    if (!this.displayed) return Promise.reject(new Error('Connect the ROCCAT mouse first.'));
    return this.mutate({field: 'dpi', stage: this.displayed[17] + 1, value}, consent);
  }
  setDpiStage(stage: number, value: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    return this.mutate({field: 'dpi', stage, value}, consent);
  }
  setActiveDpiStage(stage: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    return this.mutate({field: 'active', stage}, consent);
  }
  setPollingRate(value: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    return this.mutate({field: 'polling', value}, consent);
  }
  cancel(): void {this.end(new Error('ROCCAT session cancelled.'));}
  async disconnect(): Promise<void> {this.end(new Error('ROCCAT session closed.')); await this.close();}
}

export function createRoccatSession(device: HidDevice, options: RoccatSessionOptions = {}): MouseSession {
  if (!matchRoccatAdapter(device)) throw new Error('Unsupported ROCCAT configuration interface.');
  return new RoccatSession(device as FeatureDevice, options);
}
