import type {HidCollection, HidDevice, HidReport} from '../hid';
import type {DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch} from './runtime';
import { DeviceError } from './core/device-error';
import {HidSession} from './core/session';
import type {HidTransport} from './core/transport';
import type {WriteTarget} from './core/write-gate';
import {ROCCAT_CANDIDATES, ROCCAT_DEVICE_SOURCE, ROCCAT_FEATURE_BYTES, ROCCAT_SOURCE} from './roccat-candidates';
import {decodeRoccatSettings, patchRoccatSettings, roccatFeature, roccatProfile, roccatStatus,
  ROCCAT_POLLING_RATES, type RoccatChange} from './roccat-codec';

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

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((value, index) => value === b[index]);

class RoccatSession extends HidSession<DeviceRuntimeState, Uint8Array<ArrayBuffer>> implements MouseSession {
  private readonly interval: number;
  private readonly busyDelay: number;

  constructor(device: HidTransport, options: RoccatSessionOptions) {
    const timeoutMs = options.timeoutMs ?? 1500;
    const interval = options.pollIntervalMs ?? 10;
    const busyDelay = options.busyDelayMs ?? 100;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 20 || timeoutMs > 10000
      || !Number.isInteger(interval) || interval < 0 || interval > 1000
      || !Number.isInteger(busyDelay) || busyDelay < 0 || busyDelay > 1000) throw new Error('Invalid ROCCAT timing.');
    super(device, options, {label: 'ROCCAT', timeoutMs, text: {
      timeout: 'ROCCAT communication timed out.',
      busy: 'ROCCAT device is already in use.',
      consentRead: 'Confirm ROCCAT reads first.',
      consentWrite: 'Confirm the ROCCAT settings change first.',
      identityChanged: 'ROCCAT identity or configuration interface changed.',
      ownershipChanged: 'ROCCAT device ownership changed.',
      notConnected: 'Connect the ROCCAT mouse first.',
      disconnected: 'ROCCAT mouse disconnected.',
      closed: 'ROCCAT session closed.',
    }});
    this.interval = interval;
    this.busyDelay = busyDelay;
  }

  protected identityHolds(): boolean {
    return matchRoccatAdapter(this.device) !== null;
  }
  private connected(): void {
    this.check();
    this.requireOpen();
  }
  private async feature(id: number): Promise<Uint8Array<ArrayBuffer>> {
    this.connected();
    return roccatFeature(await this.io(() => this.device.receiveFeatureReport!(id)), id, ROCCAT_FEATURE_BYTES[id]);
  }
  private async ready(): Promise<void> {
    await this.sleep(this.interval);
    for (let attempt = 0; attempt < 10; attempt++) {
      const status = roccatStatus(await this.feature(4));
      if (status === 1) return;
      if (status === 2) throw this.fail('device-rejected', 'ROCCAT rejected the configuration request.');
      await this.sleep(status === 3 ? this.busyDelay : this.interval);
    }
    throw this.fail('device-not-ready', 'ROCCAT remained busy after ten status reads.');
  }
  private async once(): Promise<Uint8Array<ArrayBuffer>> {
    const profile = roccatProfile(await this.feature(5));
    // This selects a read bank, not the active profile or a persistent setting.
    await this.io(() => this.device.sendFeatureReport!(4, Uint8Array.of(profile, 0x80)));
    await this.ready();
    const settings = await this.feature(6);
    decodeRoccatSettings(settings, profile);
    if (roccatProfile(await this.feature(5)) !== profile) throw this.fail('changed-during-read', 'ROCCAT active profile changed during the read.');
    return settings;
  }
  private async snapshot(): Promise<Uint8Array<ArrayBuffer>> {
    const first = await this.once(), second = await this.once();
    if (!same(first, second)) throw this.fail('changed-during-read', 'ROCCAT settings changed during the read.');
    return second;
  }
  private toState(bytes: Uint8Array): DeviceRuntimeState {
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
    return this.showState(this.toState(bytes), bytes);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      this.connected(); return this.publish(await this.snapshot());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {this.connected(); return this.publish(await this.snapshot());});
  }
  private mutate(target: WriteTarget, change: RoccatChange, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    // Checked before consent, as before the shared core.
    try {this.connected();} catch (error) {return Promise.reject(error);}
    return this.writeSetting(target, consent, () => {
      if (!this.shown || this.refreshRequired) throw this.fail('stale', 'Refresh ROCCAT settings before editing.', {keepSession: true});
      const before = this.shown.slice(), expected = patchRoccatSettings(before, change);
      return async () => {
        if (this.refreshRequired || !this.shown || !same(this.shown, before)) throw this.fail('stale', 'ROCCAT displayed settings changed; refresh before editing.', {keepSession: true, refresh: true});
        const current = await this.snapshot();
        if (!same(current, before)) throw this.fail('stale', 'ROCCAT settings changed on the device; refresh before editing.', {keepSession: true, refresh: true});
        if (same(current, expected)) return this.toState(current);
        // One settings SET only. Ready status is not an acknowledgment of its contents.
        await this.sending(async () => {
          await this.io(() => this.device.sendFeatureReport!(6, expected.slice(1)));
          await this.ready();
        });
        const after = await this.verifying(() => this.snapshot());
        if (!same(after, expected)) throw this.fail('readback-mismatch', 'ROCCAT did not confirm the exact settings change. Reconnect and inspect the current profile.');
        return this.publish(after);
      };
    });
  }
  setDpi(value: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    if (!this.shown) return Promise.reject(this.fail('not-connected', 'Connect the ROCCAT mouse first.', {keepSession: true, setting: 'dpi'}));
    return this.mutate({setting: 'dpi'}, {field: 'dpi', stage: this.shown[17] + 1, value}, consent);
  }
  setDpiStage(stage: number, value: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    return this.mutate({setting: 'dpiStage', item: stage}, {field: 'dpi', stage, value}, consent);
  }
  setActiveDpiStage(stage: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    return this.mutate({setting: 'activeDpiStage', item: stage}, {field: 'active', stage}, consent);
  }
  setPollingRate(value: number, consent?: {confirm: true}): Promise<DeviceRuntimeState> {
    return this.mutate({setting: 'pollingRate'}, {field: 'polling', value}, consent);
  }
}

export function createRoccatSession(device: HidDevice, options: RoccatSessionOptions = {}): MouseSession {
  if (!matchRoccatAdapter(device)) throw new DeviceError('unsupported', 'Unsupported ROCCAT configuration interface.');
  return new RoccatSession(device as HidTransport, options);
}
