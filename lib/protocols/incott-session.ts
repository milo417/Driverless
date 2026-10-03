import type { WriteResult } from './write-result';
import { reportItemBytes } from './core/descriptor';
import { sameBytes } from './bytes';
import type { HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError, OptionalReadFailure } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  decodeIncottDpiReply,
  decodeIncottMotionSync,
  incottMotionSyncWriteRequest,
  decodeIncottIdentity,
  decodeIncottOnline,
  decodeIncottProfile,
  decodeIncottRate,
  decodeIncottStageState,
  incottDpiMaximum,
  incottDpiToRaw,
  incottDpiReadRequest,
  incottDpiWriteRequest,
  incottFeatureReply,
  incottStateReadRequest,
  type IncottIdentity,
  type IncottDpiReading,
  type IncottAxis
} from './incott-codec';

const SOURCE = 'https://incott.net/mouse/update/g23g24/incott-app(1.4.0.3).zip';
const WEB = 'https://incott.net/mouse/js/chunk-v1013.js';
const RATES = [1000, 500, 250, 125, 8000, 4000, 2000];
const QUERY_ATTEMPTS = 3;
type Issue = 'dpi' | 'polling-rate' | 'profile' | 'sensor';
interface Snapshot {
  identity: IncottIdentity;
  motion?: ReturnType<typeof decodeIncottMotionSync>;
  motionStable: boolean;
  profile?: number;
  rate?: Uint8Array;
  stages?: ReturnType<typeof decodeIncottStageState>;
  dpi?: { x: IncottDpiReading; y: IncottDpiReading }[];
}
type Change =
  | { kind: 'dpi'; stage: number; value: number }
  | { kind: 'table'; values: { x: number; y: number }[] }
  | { kind: 'rate'; value: number }
  | { kind: 'motion'; value: boolean }
  | { kind: 'active'; value: number };
interface Write {
  packet: Uint8Array<ArrayBuffer>;
  expected: Snapshot;
}
function sameMotion(a: Snapshot, b: Snapshot): boolean {
  return (
    a.motionStable &&
    b.motionStable &&
    !!a.motion === !!b.motion &&
    (!a.motion || sameBytes(a.motion.raw, b.motion!.raw))
  );
}
function same(a: Snapshot, b: Snapshot, required?: Change['kind']): boolean {
  if (!sameMotion(a, b)) return false;
  if (!sameBytes(a.identity.raw, b.identity.raw) || a.profile !== b.profile) return false;
  if (required === 'motion' && (!!a.rate !== !!b.rate || !!a.stages !== !!b.stages || !!a.dpi !== !!b.dpi))
    return false;
  if (required === 'rate' && (!a.rate || !b.rate)) return false;
  if (['dpi', 'table', 'active'].includes(required ?? '') && (!a.dpi || !b.dpi || !a.stages || !b.stages))
    return false;
  if (a.rate && b.rate && !sameBytes(a.rate, b.rate)) return false;
  if (a.stages && b.stages && !sameBytes(a.stages.raw, b.stages.raw)) return false;
  return (
    !a.dpi ||
    !b.dpi ||
    a.dpi.every(
      (entry, index) =>
        sameBytes(entry.x.raw, b.dpi![index].x.raw) && sameBytes(entry.y.raw, b.dpi![index].y.raw)
    )
  );
}
function reportBytes(report: HidReport): number {
  if (!Array.isArray(report?.items) || !report.items.length || report.items.length > 64) return -1;
  return reportItemBytes(report);
}
export function matchIncottAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x093a ||
    ![0x622c, 0x522c].includes(device.productId) ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 32
  )
    return null;
  let candidates = 0,
    reports = 0;
  for (const collection of device.collections) {
    if (!collection || !Array.isArray(collection.featureReports) || !Array.isArray(collection.children))
      return null;
    const found = collection.featureReports.filter(report => report?.reportId === 9);
    reports += found.length;
    if (
      collection.usagePage === 0xff05 &&
      collection.usage === 1 &&
      found.length === 1 &&
      reportBytes(found[0]) === 8
    )
      candidates++;
  }
  if (candidates !== 1 || reports !== 1) return null;
  return {
    adapterId: 'incott-gseries-config',
    model: 'Incott configuration endpoint',
    vendorId: device.vendorId,
    productId: device.productId,
    connection: device.productId === 0x522c ? 'receiver' : 'wired',
    discovery: 'protocol-handshake',
    hardwareVerified: false,
    writeMode: 'read-only',
    evidence: [SOURCE, WEB]
  };
}
function plan(before: Snapshot, change: Change): Write[] {
  if (before.profile === undefined || !before.identity.model)
    throw new DeviceError('read-only', 'Read a supported Incott identity and active profile before editing.');
  const next = structuredClone(before),
    writes: Write[] = [];
  const add = (packet: Uint8Array<ArrayBuffer>) => writes.push({ packet, expected: structuredClone(next) });
  if (change.kind === 'motion') {
    if (typeof change.value !== 'boolean')
      throw new DeviceError('invalid-value', 'Incott Motion Sync requires a Boolean.', {
        setting: 'motionSync'
      });
    if (!next.motionStable || next.motion?.current === undefined)
      throw new DeviceError('unavailable', 'Stable Incott Motion Sync readback is unavailable.', {
        setting: 'motionSync'
      });
    if (next.motion.current !== change.value) {
      next.motion.current = change.value;
      next.motion.raw[2] = Number(change.value);
      add(incottMotionSyncWriteRequest(change.value));
    }
    return writes;
  }
  if (change.kind === 'rate') {
    const index = RATES.indexOf(change.value);
    const highRate = before.identity.link === 'receiver' && before.identity.is8kReceiver;
    if (!next.rate || index < 0 || (!highRate && change.value > 1000))
      throw new DeviceError(
        'unavailable',
        'Incott polling rate is unavailable or unsupported on this connection.',
        { setting: 'pollingRate' }
      );
    if (next.rate[1] !== index) {
      next.rate[1] = index;
      add(Uint8Array.of(1, index, 0, 0, 0, 0, 0, 0));
    }
    return writes;
  }
  if (!next.stages || !next.dpi || !next.identity.sensor)
    throw new DeviceError('unavailable', 'Incott DPI readback is unavailable.');
  if (change.kind === 'active') {
    if (!Number.isInteger(change.value) || change.value < 1 || change.value > next.stages.count)
      throw new DeviceError('invalid-value', 'Select an enabled Incott stage.', {
        setting: 'activeDpiStage'
      });
    if (next.stages.active !== change.value - 1) {
      next.stages.active = change.value - 1;
      next.stages.raw[2] = change.value - 1;
      add(Uint8Array.of(3, next.stages.count, change.value - 1, 0, 0, 0, 0, 0));
    }
    return writes;
  }
  const values = next.dpi.slice(0, next.stages.count).map(row => ({ x: row.x.dpi, y: row.y.dpi }));
  if (change.kind === 'dpi') {
    if (!Number.isInteger(change.stage) || change.stage < 1 || change.stage > next.stages.count)
      throw new DeviceError('invalid-value', 'Select an enabled Incott stage.', { setting: 'dpiStage' });
    incottDpiToRaw(change.value, next.identity.sensor);
    values[change.stage - 1] = { x: change.value, y: change.value };
  } else {
    if (!Array.isArray(change.values) || change.values.length !== values.length)
      throw new DeviceError('invalid-value', 'Keep the currently enabled Incott stage count.', {
        setting: 'dpiTable'
      });
    for (const [index, value] of change.values.entries()) {
      if (
        !value ||
        Object.keys(value).length !== 2 ||
        !Object.hasOwn(value, 'x') ||
        !Object.hasOwn(value, 'y')
      )
        throw new DeviceError('invalid-value', 'Invalid Incott DPI axes.', { setting: 'dpiTable' });
      incottDpiToRaw(value.x, next.identity.sensor);
      incottDpiToRaw(value.y, next.identity.sensor);
      values[index] = { ...value };
    }
  }
  for (const [index, value] of values.entries()) {
    const stage = next.dpi[index];
    const axes: IncottAxis[] =
      value.x === value.y && (value.x !== stage.x.dpi || value.y !== stage.y.dpi)
        ? [0]
        : [
            ...(value.x === stage.x.dpi ? [] : [1 as const]),
            ...(value.y === stage.y.dpi ? [] : [2 as const])
          ];
    for (const axis of axes) {
      const dpi = axis === 2 ? value.y : value.x,
        origin = axis === 2 ? stage.y : stage.x;
      const packet = incottDpiWriteRequest(index, axis, dpi, next.identity.sensor, origin.raw),
        rawCpi = incottDpiToRaw(dpi, next.identity.sensor);
      for (const key of axis === 0
        ? (['x', 'y'] as const)
        : axis === 1
          ? (['x'] as const)
          : (['y'] as const)) {
        stage[key].raw[2] = rawCpi & 255;
        stage[key].raw[3] = rawCpi >>> 8;
        stage[key].rawCpi = rawCpi;
        stage[key].dpi = dpi;
      }
      add(packet);
    }
  }
  return writes;
}

class Session extends HidSession<DeviceRuntimeState, Snapshot> implements MouseSession {
  private issues = new Map<Issue, string>();
  constructor(
    device: HidTransport,
    private match: RuntimeAdapterMatch,
    options: MouseSessionOptions
  ) {
    super(device, options, { label: 'Incott', timeoutMs: options.timeoutMs ?? 1800 });
  }
  protected identityHolds(): boolean {
    return matchIncottAdapter(this.device)?.productId === this.match.productId;
  }
  private async query(packet: Uint8Array<ArrayBuffer>): Promise<Uint8Array | null> {
    this.check();
    this.requireOpen();
    try {
      await this.io(() => this.device.receiveFeatureReport!(9));
    } catch (error) {
      // A drain can report no feature-read support before a command is issued;
      // let the commanded read below decide availability. Other errors are real.
      if (!(error instanceof Error && error.name === 'NotSupportedError')) throw error;
    }
    await this.io(() => this.device.sendFeatureReport!(9, packet));
    await this.sleep(packet[0] === 0x8f ? 30 : 10);
    for (let attempt = 0; attempt < QUERY_ATTEMPTS; attempt++) {
      let reply: DataView;
      try {
        reply = await this.io(() => this.device.receiveFeatureReport!(9));
      } catch (error) {
        if (error instanceof Error && error.name === 'NotSupportedError') {
          await this.sleep(80);
          return null;
        }
        throw error;
      }
      this.check();
      const body = incottFeatureReply(reply, packet);
      if (body) {
        await this.sleep(80);
        return body;
      }
      if (attempt + 1 < QUERY_ATTEMPTS) await this.sleep(10);
    }
    await this.sleep(80);
    return null;
  }
  private async optional<T>(feature: Issue, read: () => Promise<T>): Promise<T | undefined> {
    if (this.issues.has(feature)) return;
    try {
      return await read();
    } catch (error) {
      if (error instanceof OptionalReadFailure) {
        this.issues.set(feature, error.message);
        return;
      }
      throw error;
    }
  }
  private decoded<T>(raw: Uint8Array | null, decode: (raw: Uint8Array) => T, optional = false): T {
    const missing = 'Incott query returned an unavailable or malformed reply.';
    // An optional read's issue keeps the 'Error: ' prefix it had when this was a thrown plain Error.
    if (!raw) throw optional ? new OptionalReadFailure(`Error: ${missing}`) : this.fail('protocol', missing);
    try {
      return decode(raw);
    } catch (error) {
      if (optional) throw new OptionalReadFailure(String(error));
      throw error;
    }
  }
  private async snapshot(): Promise<Snapshot> {
    const identity = this.decoded(await this.query(incottStateReadRequest('identity')), raw =>
      decodeIncottIdentity(raw, this.match.connection === 'receiver' ? 'receiver' : 'wired')
    );
    if (
      identity.link === 'receiver' &&
      !this.decoded(await this.query(incottStateReadRequest('online')), decodeIncottOnline)
    )
      throw this.fail('device-not-ready', 'The Incott receiver has no online mouse.');
    // This captured tuple bounds initial coverage; it is not a firmware requirement.
    const motionScope =
      this.match.vendorId === 0x093a &&
      this.match.productId === 0x522c &&
      identity.raw[1] === 1 &&
      identity.modelId === 0x0e &&
      identity.raw[3] === 2 &&
      identity.raw[4] === 0xf0 &&
      identity.raw[5] === 0xf1;
    let motion: Snapshot['motion'];
    if (motionScope) {
      // Always sample, even after a feature issue: optional() intentionally latches other reads.
      try {
        motion = this.decoded(
          await this.query(incottStateReadRequest('motion')),
          decodeIncottMotionSync,
          true
        );
      } catch (error) {
        if (!(error instanceof OptionalReadFailure)) throw error;
        this.issues.set('sensor', error.message);
      }
    }
    const profile = await this.optional('profile', async () =>
      this.decoded(await this.query(incottStateReadRequest('profile')), decodeIncottProfile, true)
    );
    const rate = await this.optional('polling-rate', async () =>
      this.decoded(
        await this.query(incottStateReadRequest('rate')),
        raw => {
          decodeIncottRate(raw);
          return raw;
        },
        true
      )
    );
    const stages = await this.optional('dpi', async () =>
      this.decoded(await this.query(incottStateReadRequest('stages')), decodeIncottStageState, true)
    );
    if (!identity.sensor)
      this.issues.set(
        'dpi',
        'The Incott sensor tag has no confirmed DPI conversion. Other independent controls remain available.'
      );
    const dpi = await this.optional('dpi', async () => {
      const x: IncottDpiReading[] = [],
        y: IncottDpiReading[] = [];
      for (const [axis, list] of [
        [1, x],
        [2, y]
      ] as const)
        for (let stage = 0; stage < 6; stage++)
          list.push(
            this.decoded(
              await this.query(incottDpiReadRequest(stage, axis)),
              raw => decodeIncottDpiReply(raw, identity.sensor!),
              true
            )
          );
      if (x.some((value, index) => value.rgb.some((byte, i) => byte !== y[index].rgb[i])))
        throw new OptionalReadFailure(
          'Incott axis reads disagree on the stage color. Refresh before editing DPI.'
        );
      return x.map((value, index) => ({ x: value, y: y[index] }));
    });
    const endProfile = await this.optional('profile', async () =>
      this.decoded(await this.query(incottStateReadRequest('profile')), decodeIncottProfile, true)
    );
    const endIdentity = this.decoded(await this.query(incottStateReadRequest('identity')), raw =>
      decodeIncottIdentity(raw, identity.link)
    );
    if (
      identity.link === 'receiver' &&
      !this.decoded(await this.query(incottStateReadRequest('online')), decodeIncottOnline)
    )
      throw this.fail('device-not-ready', 'The Incott receiver lost its online mouse.');
    if (
      !sameBytes(identity.raw, endIdentity.raw) ||
      (profile !== undefined && endProfile !== undefined && profile !== endProfile)
    )
      throw this.fail(
        'changed-during-read',
        'Incott identity or active profile changed during reading. Refresh to inspect the current target.',
        { keepSession: true, refresh: true }
      );
    return { identity, profile: endProfile, rate, stages, dpi, motion, motionStable: true };
  }
  private async stable(): Promise<Snapshot> {
    const first = await this.snapshot(),
      last = await this.snapshot();
    if (
      !sameBytes(first.identity.raw, last.identity.raw) ||
      (first.profile !== last.profile && first.profile !== undefined && last.profile !== undefined)
    )
      throw this.fail(
        'changed-during-read',
        'Incott target changed during reading. Refresh before editing.',
        { keepSession: true, refresh: true }
      );
    if (first.rate && last.rate && !sameBytes(first.rate, last.rate)) {
      this.issues.set('polling-rate', 'Incott polling rate changed during reading.');
      delete last.rate;
    }
    if (
      (first.stages && last.stages && !sameBytes(first.stages.raw, last.stages.raw)) ||
      (first.dpi &&
        last.dpi &&
        !first.dpi.every(
          (entry, index) =>
            sameBytes(entry.x.raw, last.dpi![index].x.raw) && sameBytes(entry.y.raw, last.dpi![index].y.raw)
        ))
    ) {
      this.issues.set('dpi', 'Incott DPI settings changed during reading.');
      delete last.dpi;
      delete last.stages;
    }
    last.motionStable = sameMotion(first, last);
    if (!last.motionStable)
      this.issues.set('sensor', 'Incott Motion Sync changed during reading. Refresh before editing.');
    else if (last.motion?.current !== undefined) this.issues.delete('sensor');
    else if (last.motion)
      this.issues.set('sensor', 'Incott Motion Sync returned an unknown value; its raw state is preserved.');
    if (this.issues.has('dpi')) {
      delete last.dpi;
      delete last.stages;
    }
    return last;
  }
  private publish(snapshot: Snapshot): DeviceRuntimeState {
    this.check();
    const writable = !!snapshot.identity.model && snapshot.profile !== undefined;
    const state: DeviceRuntimeState = {
      adapterId: this.match.adapterId,
      model: snapshot.identity.model ? `Incott ${snapshot.identity.model}` : 'Incott unrecognized model',
      protocolVersion: 'Incott native GET82 / Feature 9',
      connection: this.match.connection,
      settingsTarget: snapshot.profile === undefined ? 'incott:unavailable' : `incott:${snapshot.profile}`,
      hardwareVerified: false,
      writeMode: writable ? 'experimental-device' : 'read-only',
      telemetry: { activeProfile: snapshot.profile === undefined ? undefined : snapshot.profile + 1 },
      featureIssues: [...this.issues].map(([feature, message]) => ({ feature, message }))
    };
    if (snapshot.motionStable && snapshot.motion?.current !== undefined)
      state.motionSync = { current: snapshot.motion.current };
    if (snapshot.rate) {
      const current = decodeIncottRate(snapshot.rate);
      state.telemetry!.pollingRateHz = current;
      state.pollingRate = {
        current,
        options: RATES.filter(
          value => (snapshot.identity.link === 'receiver' && snapshot.identity.is8kReceiver) || value <= 1000
        )
      };
    }
    if (snapshot.stages && snapshot.dpi && snapshot.identity.sensor) {
      const { count, active } = snapshot.stages,
        values = snapshot.dpi.slice(0, count),
        max = incottDpiMaximum(snapshot.identity.sensor);
      state.telemetry!.dpiStages = values.map(row => ({ x: row.x.dpi, y: row.y.dpi }));
      state.telemetry!.dpiX = values[active].x.dpi;
      state.telemetry!.dpiY = values[active].y.dpi;
      state.telemetry!.activeStage = active + 1;
      state.dpi = {
        current: values[active].x.dpi,
        min: 50,
        max,
        step: 50,
        axes: 'xy',
        editableStages: values.map((_, i) => i + 1)
      };
      state.dpiStageControls = {
        min: 50,
        max,
        step: 50,
        axes: 'xy',
        stages: values.map((row, i) => ({ stage: i + 1, value: row.x.dpi }))
      };
      state.dpiTable = { min: 50, max, step: 50, minStages: count, maxStages: count, axes: 'independent' };
      state.activeDpiStage = { current: active + 1, options: values.map((_, i) => i + 1) };
    }
    return this.showState(state, snapshot);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (this.owned) throw this.fail('internal', 'Incott session is already connected.');
      await this.open();
      return this.publish(await this.stable());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      this.issues.clear();
      return this.publish(await this.stable());
    });
  }
  private change(
    target: WriteTarget,
    change: Change,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.writeSetting(target, consent, () => {
      if (!this.shown || this.refreshRequired)
        throw this.fail('stale', 'Refresh Incott settings before editing.');
      const shown = structuredClone(this.shown),
        request = structuredClone(change);
      plan(shown, request);
      return async () => {
        if (!this.shown || this.refreshRequired || !same(shown, this.shown, request.kind))
          throw this.fail(
            'stale',
            'Incott settings changed since this edit was requested. Refresh before editing.',
            { keepSession: true, refresh: true }
          );
        let before = await this.stable();
        if (!same(shown, before, request.kind))
          throw this.fail(
            'stale',
            'Incott settings changed since display or required readback is unavailable. Refresh before editing.',
            { keepSession: true, refresh: true }
          );
        const writes = plan(before, request);
        for (const [index, write] of writes.entries()) {
          await this.sending(async () => {
            await this.io(() => this.device.sendFeatureReport!(9, write.packet));
            await this.sleep(200);
          });
          const after = await this.verifying(() => this.stable());
          if (!same(write.expected, after, request.kind))
            throw this.fail(
              'readback-mismatch',
              `Incott write ${index + 1}/${writes.length} was sent, but independent readback did not confirm the expected settings. A partial change may have applied. Refresh to inspect it; no write was repeated.`,
              { keepSession: true, refresh: true }
            );
          before = after;
        }
        return this.publish(before);
      };
    });
  }
  setMotionSync(value: boolean, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'motionSync' }, { kind: 'motion', value }, consent);
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change(
      { setting: 'dpi' },
      { kind: 'dpi', stage: (this.shown?.stages?.active ?? -1) + 1, value },
      consent
    );
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'dpiStage', item: stage }, { kind: 'dpi', stage, value }, consent);
  }
  setDpiTable(
    values: { x: number; y: number }[],
    consent: { confirm: true }
  ): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'dpiTable' }, { kind: 'table', values }, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'pollingRate' }, { kind: 'rate', value }, consent);
  }
  setActiveDpiStage(value: number, consent: { confirm: true }): Promise<WriteResult<DeviceRuntimeState>> {
    return this.change({ setting: 'activeDpiStage', item: value }, { kind: 'active', value }, consent);
  }
}
export function createIncottSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchIncottAdapter(device),
    feature = requireTransport(device, ['feature']);
  if (!match || !feature) throw new DeviceError('unsupported', 'Unsupported Incott configuration interface.');
  return new Session(feature, match, options);
}
