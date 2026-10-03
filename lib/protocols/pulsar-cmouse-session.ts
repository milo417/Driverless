import type { WriteResult } from './write-result';
import type { HidDevice } from '../hid';
import type { DeviceRuntimeState, MouseSession, MouseSessionOptions, RuntimeAdapterMatch } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidTransport, type InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  getPulsarCCandidate,
  hasPulsarCChannel,
  PULSAR_C_CONFIG_SOURCE,
  PULSAR_C_SENSOR_SOURCE,
  PULSAR_C_SOURCE
} from './pulsar-cmouse-candidates';
import {
  decodePulsarCBattery,
  decodePulsarCColor,
  decodePulsarCDpi,
  decodePulsarCIdentity,
  decodePulsarCReply,
  decodePulsarCScalar,
  encodePulsarCColor,
  encodePulsarCDpi,
  encodePulsarCHandshake,
  encodePulsarCOnline,
  encodePulsarCQuery,
  encodePulsarCRate,
  encodePulsarCRead,
  encodePulsarCScalar,
  encodePulsarCWrite,
  pulsarCDpiValues,
  readPulsarCDpi,
  readPulsarCRate,
  PULSAR_C_RATES,
  type PulsarCDeviceIdentity
} from './pulsar-cmouse-codec';

export function matchPulsarCAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const candidate = getPulsarCCandidate(device?.vendorId, device?.productId);
  if (!candidate || !hasPulsarCChannel(device)) return null;
  return {
    adapterId: 'pulsar-cmouse-config',
    model: device.productName?.trim() || candidate.model,
    vendorId: device.vendorId,
    productId: device.productId,
    connection: candidate.connection,
    discovery: 'protocol-handshake',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [PULSAR_C_SOURCE, PULSAR_C_CONFIG_SOURCE, PULSAR_C_SENSOR_SOURCE]
  };
}
export interface PulsarCState extends DeviceRuntimeState {
  adapterId: 'pulsar-cmouse-config';
  hardwareVerified: false;
  evidenceLevel: 'source-reviewed-synthetic-tested';
  identityVerified: false;
  telemetry: NonNullable<DeviceRuntimeState['telemetry']> & {
    cid: number;
    mid: number;
    sensor: string;
    connectionType: number;
    receiverAddress: number[];
    storedPollingRateHz?: number;
  };
}
interface Snapshot {
  identity: PulsarCDeviceIdentity;
  profile: number | null;
  address: number[];
  core: number[];
  extended: number[];
  controls: number[];
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
class Session extends HidSession<PulsarCState, Snapshot> implements MouseSession {
  constructor(
    device: HidTransport,
    private readonly match: RuntimeAdapterMatch,
    options: MouseSessionOptions
  ) {
    super(device, options, {
      label: 'Pulsar cMouse',
      timeoutMs: options.timeoutMs ?? 1800,
      input: 'construct',
      openBeforeDeadline: true
    });
  }
  protected identityHolds(): boolean {
    return (
      this.device.vendorId === this.match.vendorId &&
      this.device.productId === this.match.productId &&
      !!matchPulsarCAdapter(this.device)
    );
  }
  private exchange(request: Uint8Array, optional = false): Promise<Uint8Array | null> {
    this.check();
    this.requireOpen();
    // Input may arrive before sendReport settles. The request settles only
    // once both have completed, so no other command or publication can start.
    return this.request({
      send: () => this.device.sendReport!(8, Uint8Array.from(request)),
      accept: input => this.reply(input, request, optional)
    });
  }
  /** The reply to `request`, or undefined when the input report belongs to another command. */
  private reply(
    input: InputReport,
    request: Uint8Array,
    optional: boolean
  ): { value: Uint8Array | null } | undefined {
    if (input.reportId !== 8 || !(input.data instanceof DataView)) return undefined;
    if (input.data.byteLength && input.data.getUint8(0) !== request[0]) return undefined;
    return { value: decodePulsarCReply(input.data, request, optional) };
  }
  private async identity(): Promise<PulsarCDeviceIdentity> {
    return decodePulsarCIdentity(
      (await this.exchange(encodePulsarCHandshake(crypto.getRandomValues(new Uint8Array(4)))))!
    );
  }
  private async online(control: boolean): Promise<number[]> {
    for (let attempt = 0; attempt < 20; attempt++) {
      const reply = (await this.exchange(encodePulsarCOnline(control)))!;
      if (reply[9] === 1) {
        await new Promise(resolve => setTimeout(resolve, 10));
        continue;
      }
      if (reply[5] !== 1) throw this.fail('device-not-ready', 'Pulsar receiver has no online mouse.');
      return [...reply.slice(6, 9)];
    }
    throw this.fail('device-not-ready', 'Pulsar mouse stayed busy. Reconnect to retry.');
  }
  private async controlled<T>(operation: (address: number[]) => Promise<T>): Promise<T> {
    const address = await this.online(true);
    try {
      return await operation(address);
    } finally {
      if (!this.failure && !same(address, await this.online(false)))
        throw this.fail(
          'identity-changed',
          'Pulsar receiver changed while releasing device control. Reconnect to inspect.'
        );
    }
  }
  private async profile(): Promise<number | null> {
    const reply = await this.exchange(encodePulsarCQuery('profile'), true);
    return reply ? reply[5] : null;
  }
  private async flash(address: number, length: number, optional = false): Promise<number[]> {
    const data: number[] = [];
    for (let offset = 0; offset < length; offset += 10) {
      const count = Math.min(10, length - offset),
        reply = await this.exchange(encodePulsarCRead(address + offset, count), optional);
      if (!reply) return [];
      data.push(...reply.slice(5, 5 + count));
    }
    return data;
  }
  private async sample(address: number[]): Promise<Snapshot> {
    const identity = await this.identity(),
      profile = await this.profile();
    const core = await this.flash(0, 76),
      extended = identity.sensor === '3955' ? await this.flash(6912, 48) : [];
    const controls = await this.flash(169, 10, true);
    if (
      !same(identity, await this.identity()) ||
      profile !== (await this.profile()) ||
      !same(address, await this.online(true))
    )
      throw this.fail('changed-during-read', 'Pulsar identity, profile or receiver changed during the read.');
    return { identity, profile, address: [...address], core, extended, controls };
  }
  private async stable(address: number[]): Promise<Snapshot> {
    const first = await this.sample(address),
      second = await this.sample(address);
    if (!same(first, second))
      throw this.fail(
        'changed-during-read',
        'Pulsar settings changed during the read. Reconnect before writing.'
      );
    this.toState(second);
    return second;
  }
  private toState(snapshot: Snapshot): PulsarCState {
    const { identity, core, extended, controls } = snapshot;
    const pair = (start: number) => decodePulsarCScalar(Uint8Array.from(core.slice(start, start + 2)));
    // Stage count and active stage stay fatal. They are not values in a field this build
    // reads: count bounds the record loop below and active indexes into it.
    const count = pair(2),
      active = pair(4) + 1;
    if (count < 1 || count > 8 || active < 1 || active > count)
      throw this.fail('protocol', 'Invalid Pulsar DPI stage selection.');
    const issues: NonNullable<DeviceRuntimeState['featureIssues']> = [];
    const rateReading = readPulsarCRate(Uint8Array.from(core.slice(0, 2)));
    if (rateReading.hz === null)
      issues.push({
        feature: 'polling-rate',
        kind: 'limitation',
        label: { zh: '回报率暂不可读', en: 'Polling rate unreadable' },
        message: `Pulsar polling: ${rateReading.issue}`
      });
    const rate = rateReading.hz === null ? undefined : Math.min(rateReading.hz, identity.maxRate);
    const recordLength = identity.sensor === '3955' ? 6 : 4,
      rows = identity.sensor === '3955' ? extended : core.slice(12, 44);
    const readings = Array.from({ length: count }, (_, index) =>
      readPulsarCDpi(Uint8Array.from(rows.slice(index * recordLength, (index + 1) * recordLength)), identity)
    );
    const unread = readings.flatMap((reading, index) =>
      reading.issues.map(issue => `stage ${index + 1} ${issue.axis}: ${issue.reason}`)
    );
    // The table is withheld whole rather than shortened. A list missing stage 3 would be
    // read as if stage 4's value belonged to stage 3, and the stage numbers are what the
    // active-stage scalar and every write address are keyed on.
    const stages = unread.length
      ? undefined
      : readings.map(reading => ({ x: reading.x as number, y: reading.y as number }));
    if (unread.length)
      issues.push({
        feature: 'dpi',
        kind: 'limitation',
        label: { zh: '部分 DPI 档位暂不可读', en: 'Some DPI stages unreadable' },
        message: `Pulsar DPI table: ${unread.join('; ')}`
      });
    const colors = Array.from({ length: count }, (_, index) =>
      decodePulsarCColor(Uint8Array.from(core.slice(44 + index * 4, 48 + index * 4)))
    );
    const optionalScalar = (address: number, max: number) => {
      try {
        const value = decodePulsarCScalar(Uint8Array.from(controls.slice(address - 169, address - 167)));
        return value <= max ? value : undefined;
      } catch {
        return undefined;
      }
    };
    const debounce = optionalScalar(169, identity.debounceMax),
      motion = optionalScalar(171, 1),
      snap = optionalScalar(175, 1);
    const values = identity.sensor === '3955' ? undefined : pulsarCDpiValues(identity),
      stageOptions = Array.from({ length: count }, (_, index) => index + 1);
    return {
      adapterId: 'pulsar-cmouse-config',
      model: this.match.model,
      protocolVersion: `Pulsar cMouse report 8 / ${identity.sensor}`,
      connection: identity.connection,
      settingsTarget: `${identity.cid}:${identity.mid}:${snapshot.address.join('-')}:${snapshot.profile ?? 'fixed'}`,
      hardwareVerified: false,
      identityVerified: false,
      evidenceLevel: 'source-reviewed-synthetic-tested',
      // A field this build cannot read is a field it cannot preserve across a write.
      writeMode: issues.length ? 'read-only' : 'experimental-device',
      ...(stages
        ? {
            dpi: {
              current: stages[active - 1].x,
              min: identity.sensor === 'pulsar x1' ? 10 : 50,
              max: identity.dpiMax,
              step: identity.sensor === '3955' ? 1 : identity.sensor === 'pulsar x1' ? 10 : 50,
              ...(values ? { values } : {}),
              editableStages: stageOptions,
              axes: stages[active - 1].x === stages[active - 1].y ? 'xy' : 'x',
              stageAxes: Object.fromEntries(
                stages.map((stage, index) => [index + 1, stage.x === stage.y ? 'xy' : 'x'])
              )
            }
          }
        : {}),
      activeDpiStage: { current: active, options: stageOptions },
      ...(rate === undefined
        ? {}
        : {
            pollingRate: { current: rate, options: PULSAR_C_RATES.filter(value => value <= identity.maxRate) }
          }),
      ...(colors.every(Boolean)
        ? { dpiColors: { colors: colors as { r: number; g: number; b: number }[] } }
        : {}),
      ...(debounce === undefined
        ? {}
        : { debounce: { current: debounce, min: 0, max: identity.debounceMax, step: 1 } }),
      ...(motion === undefined ? {} : { motionSync: { current: motion === 1 } }),
      ...(snap === undefined ? {} : { angleSnapping: { current: snap === 1 } }),
      ...(issues.length ? { featureIssues: issues } : {}),
      telemetry: {
        cid: identity.cid,
        mid: identity.mid,
        sensor: identity.sensor,
        connectionType: identity.type,
        receiverAddress: [...snapshot.address],
        ...(snapshot.profile === null ? {} : { activeProfile: snapshot.profile + 1 }),
        ...(stages ? { dpiX: stages[active - 1].x, dpiY: stages[active - 1].y, dpiStages: stages } : {}),
        activeStage: active,
        ...(rate === undefined ? {} : { pollingRateHz: rate, storedPollingRateHz: rateReading.hz as number })
      }
    };
  }
  private publish(snapshot: Snapshot, battery?: number | null): PulsarCState {
    this.check();
    const state = this.toState(snapshot);
    if (battery === null)
      state.featureIssues = [
        ...(state.featureIssues ?? []),
        {
          feature: 'power',
          kind: 'limitation',
          label: { zh: '电量暂不可读', en: 'Battery percentage unavailable' },
          message: 'Pulsar battery percentage was not available from this read.'
        }
      ];
    else if (battery !== undefined) state.telemetry.batteryPercent = battery;
    return this.showState(state, snapshot);
  }
  private async readState(): Promise<PulsarCState> {
    const { snapshot, battery } = await this.controlled(async address => {
      const snapshot = await this.stable(address);
      let battery: number | null | undefined;
      if (
        this.match.vendorId === 0x3710 &&
        this.match.productId === 0x3414 &&
        snapshot.identity.cid === 87 &&
        snapshot.identity.mid === 1
      ) {
        const request = encodePulsarCQuery('battery');
        battery = decodePulsarCBattery(await this.exchange(request, true), request);
        if (!same(snapshot.identity, await this.identity()))
          throw this.fail('changed-during-read', 'Pulsar identity changed during the battery read.');
      }
      return { snapshot, battery };
    });
    return this.publish(snapshot, battery);
  }
  connect(): Promise<PulsarCState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.readState();
    });
  }
  read(): Promise<PulsarCState> {
    return this.enqueue(() => this.readState());
  }
  private edit(
    edited: WriteTarget,
    consent: { confirm: true } | undefined,
    prepare: (snapshot: Snapshot, state: PulsarCState) => { address: number; data: Uint8Array }
  ): Promise<WriteResult<PulsarCState>> {
    return this.writeSetting(edited, consent, () => {
      if (!this.shown || !this.state) throw this.fail('stale', 'Read the Pulsar device before writing.');
      const displayed = structuredClone(this.shown),
        state = structuredClone(this.state);
      const patch = prepare(displayed, state);
      encodePulsarCWrite(patch.address, patch.data);
      return async () => {
        if (!same(displayed, this.shown))
          throw this.fail('stale', 'Pulsar displayed settings are stale. Refresh before writing.');
        const after = await this.controlled(async address => {
          const before = await this.stable(address);
          if (!same(before, displayed))
            throw this.fail(
              'stale',
              'Pulsar settings, identity or profile changed since display. Refresh before writing.'
            );
          const expected = structuredClone(before);
          const target =
            patch.address >= 6912
              ? expected.extended
              : patch.address >= 169
                ? expected.controls
                : expected.core;
          const offset = patch.address - (patch.address >= 6912 ? 6912 : patch.address >= 169 ? 169 : 0);
          if (same(target.slice(offset, offset + patch.data.length), [...patch.data])) return before;
          target.splice(offset, patch.data.length, ...patch.data);
          await this.sending(() => this.exchange(encodePulsarCWrite(patch.address, patch.data)));
          const observed = await this.verifying(() => this.stable(address));
          if (!same(observed, expected))
            throw this.fail(
              'readback-mismatch',
              'Pulsar write readback did not match the requested setting and preserved bytes. Reconnect to inspect.'
            );
          return observed;
        });
        return this.publish(after);
      };
    });
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<PulsarCState>> {
    return this.edit({ setting: 'dpi' }, consent, (snapshot, state) =>
      this.dpiPatch(snapshot, state.activeDpiStage!.current, value)
    );
  }
  private dpiPatch(snapshot: Snapshot, stage: number, value: number): { address: number; data: Uint8Array } {
    const count = decodePulsarCScalar(Uint8Array.from(snapshot.core.slice(2, 4)));
    if (!Number.isInteger(stage) || stage < 1 || stage > count)
      throw this.fail('unavailable', 'DPI stage is not enabled in the displayed settings.', {
        keepSession: true,
        setting: 'dpiStage'
      });
    const extended = snapshot.identity.sensor === '3955',
      length = extended ? 6 : 4,
      offset = (stage - 1) * length;
    const raw = extended
      ? snapshot.extended.slice(offset, offset + length)
      : snapshot.core.slice(12 + offset, 12 + offset + length);
    // Strict on purpose, at the write boundary: the equality below and the re-encoded Y
    // are only meaningful if both axes of the previous record decoded.
    const previous = decodePulsarCDpi(Uint8Array.from(raw), snapshot.identity);
    // Scalar controls edit X while preserving an independently configured Y.
    // Equal axes stay coupled; the source supports both scalar and split-axis writes.
    return {
      address: (extended ? 6912 : 12) + offset,
      data: encodePulsarCDpi(value, previous.x === previous.y ? value : previous.y, snapshot.identity)
    };
  }
  setDpiStage(stage: number, value: number, consent: { confirm: true }): Promise<WriteResult<PulsarCState>> {
    return this.edit({ setting: 'dpiStage', item: stage }, consent, snapshot =>
      this.dpiPatch(snapshot, stage, value)
    );
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<PulsarCState>> {
    return this.edit({ setting: 'activeDpiStage', item: stage }, consent, (_snapshot, state) => {
      if (!state.activeDpiStage!.options.includes(stage))
        throw this.fail('unavailable', 'DPI stage is not enabled in the displayed settings.', {
          keepSession: true,
          setting: 'activeDpiStage'
        });
      return { address: 4, data: encodePulsarCScalar(stage - 1) };
    });
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<PulsarCState>> {
    return this.edit({ setting: 'pollingRate' }, consent, (_snapshot, state) => {
      if (!state.pollingRate!.options.includes(value))
        throw this.fail('invalid-value', 'Polling rate is not supported by the displayed connection.', {
          keepSession: true,
          setting: 'pollingRate'
        });
      return { address: 0, data: encodePulsarCRate(value) };
    });
  }
  setDpiColor(
    stage: number,
    color: { r: number; g: number; b: number },
    consent: { confirm: true }
  ): Promise<WriteResult<PulsarCState>> {
    const draft = { ...color };
    return this.edit({ setting: 'dpiColor', item: stage }, consent, (_snapshot, state) => {
      if (!state.dpiColors || !Number.isInteger(stage) || stage < 1 || stage > state.dpiColors.colors.length)
        throw this.fail('unavailable', 'DPI color is unavailable in the displayed settings.', {
          keepSession: true,
          setting: 'dpiColor'
        });
      return { address: 44 + (stage - 1) * 4, data: encodePulsarCColor(draft) };
    });
  }
  setDebounce(value: number, consent: { confirm: true }): Promise<WriteResult<PulsarCState>> {
    return this.edit({ setting: 'debounce' }, consent, (_snapshot, state) => {
      if (!state.debounce || !Number.isInteger(value) || value < 0 || value > state.debounce.max)
        throw this.fail('unavailable', 'Debounce is unavailable or outside the displayed range.', {
          keepSession: true,
          setting: 'debounce'
        });
      return { address: 169, data: encodePulsarCScalar(value) };
    });
  }
  setMotionSync(value: boolean, consent: { confirm: true }): Promise<WriteResult<PulsarCState>> {
    return this.edit({ setting: 'motionSync' }, consent, (_snapshot, state) => {
      if (!state.motionSync || typeof value !== 'boolean')
        throw this.fail('unavailable', 'Motion Sync is unavailable in the displayed settings.', {
          keepSession: true,
          setting: 'motionSync'
        });
      return { address: 171, data: encodePulsarCScalar(value ? 1 : 0) };
    });
  }
  setAngleSnapping(value: boolean, consent: { confirm: true }): Promise<WriteResult<PulsarCState>> {
    return this.edit({ setting: 'angleSnapping' }, consent, (_snapshot, state) => {
      if (!state.angleSnapping || typeof value !== 'boolean')
        throw this.fail('unavailable', 'Angle snapping is unavailable in the displayed settings.', {
          keepSession: true,
          setting: 'angleSnapping'
        });
      return { address: 175, data: encodePulsarCScalar(value ? 1 : 0) };
    });
  }
}
export function createPulsarCSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchPulsarCAdapter(device),
    transport = requireTransport(device, ['output', 'input']);
  if (!match || !transport)
    throw new DeviceError(
      'unsupported',
      'No reviewed Pulsar cMouse output/input adapter matches this device.'
    );
  return new Session(transport, match, options);
}
