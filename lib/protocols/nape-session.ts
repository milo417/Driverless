import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport, type InputReport } from './core/transport';
import {
  NAPE_BINDING_COMMAND,
  decodeNapeEncoder,
  decodeNapeGestures,
  decodeNapeKeys,
  encodeNapeEncoderRead,
  encodeNapeGesturesRead,
  encodeNapeKeysRead
} from './nape-bindings-codec';
import { napeBindingGroups, napeBindingPlan } from './nape-binding-settings';
import {
  NAPE_CANDIDATES,
  NAPE_DEFINITION_SOURCE,
  NAPE_LAUNCHER_SOURCE,
  NAPE_PRODUCT_API_SOURCE,
  NAPE_PRODUCT_SOURCE,
  NAPE_RECEIVER_API_SOURCE,
  napeCandidate,
  type NapeConnection
} from './nape-candidates';
import {
  NAPE_COMMAND,
  NAPE_DPI,
  NAPE_REPORT_BYTES,
  decodeNapeActiveDpiStage,
  decodeNapeCurrentLayer,
  decodeNapeDpiGearCount,
  decodeNapeDpiValue,
  decodeNapeFirmware,
  decodeNapeLayerCount,
  decodeNapeOrientation,
  decodeNapePolling,
  decodeNapeReceiver,
  encodeNapeActiveDpiStage,
  encodeNapeCommand,
  encodeNapeDpiStageValue,
  encodeNapeLayer,
  encodeNapeOrientation,
  encodeNapePolling,
  napePollingExponent,
  napeSnapshotKey,
  validNapeDpi,
  type NapeSnapshot
} from './nape-codec';

export interface NapeAdapterMatch {
  adapterId: 'keychron-nape-pro';
  model: string;
  vendorId: 0x3434;
  productId: number;
  connection: NapeConnection;
  hardwareVerified: false;
  writeMode: 'experimental-device';
  evidence: string[];
}
export interface NapeDeviceState extends DeviceRuntimeState {
  adapterId: 'keychron-nape-pro';
  identityVerified: false;
  evidenceLevel: 'source-reviewed-synthetic-tested';
  orientation: { current: number; options: number[]; layers: { layer: number; degrees: number }[] };
  pollingTransport: 'usb' | 'receiver';
}
export interface NapeSessionOptions {
  timeoutMs?: number;
  hidApi?: HidHost;
}
export interface NapeSession extends EventTarget {
  connect(): Promise<NapeDeviceState>;
  read(): Promise<NapeDeviceState>;
  setDpi(value: number, consent?: { confirm: true }): Promise<NapeDeviceState>;
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<NapeDeviceState>;
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<NapeDeviceState>;
  setPollingRate(value: number, consent?: { confirm: true }): Promise<NapeDeviceState>;
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<NapeDeviceState>;
  cancel(): void;
  disconnect(): Promise<void>;
}

function reportBytes(report: HidReport): number {
  if (
    !report ||
    !Number.isInteger(report.reportId) ||
    report.reportId < 0 ||
    report.reportId > 0xff ||
    !Array.isArray(report.items) ||
    !report.items.length ||
    report.items.length > 64
  )
    return -1;
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportSize) ||
      !Number.isInteger(item.reportCount) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 1024
    )
      return -1;
    bits += item.reportSize * item.reportCount;
  }
  return bits % 8 ? -1 : bits / 8;
}

export function matchNapeAdapter(device: HidDevice): NapeAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x3434 ||
    !Number.isInteger(device.productId) ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 64
  )
    return null;
  const candidate = napeCandidate(device.productId);
  if (!candidate) return null;
  const queue: { collection: HidCollection; depth: number; protectedParent: boolean }[] =
    device.collections.map(collection => ({ collection, depth: 0, protectedParent: false }));
  let visited = 0;
  let channelCount = 0;
  let inputZeroCount = 0;
  let outputZeroCount = 0;
  let featureZeroCount = 0;
  while (queue.length) {
    const { collection, depth, protectedParent } = queue.shift()!;
    if (
      ++visited > 64 ||
      depth > 8 ||
      !collection ||
      !Number.isInteger(collection.usagePage) ||
      collection.usagePage < 0 ||
      collection.usagePage > 0xffff ||
      !Number.isInteger(collection.usage) ||
      collection.usage < 0 ||
      collection.usage > 0xffff ||
      !Array.isArray(collection.children) ||
      !Array.isArray(collection.inputReports) ||
      !Array.isArray(collection.outputReports) ||
      !Array.isArray(collection.featureReports)
    )
      return null;
    const protectedNode = protectedParent || collection.usagePage < 0xff00;
    for (const report of collection.inputReports) {
      if (reportBytes(report) < 0) return null;
      if (report.reportId === 0) inputZeroCount++;
    }
    for (const report of collection.outputReports) {
      if (reportBytes(report) < 0) return null;
      if (report.reportId === 0) outputZeroCount++;
    }
    for (const report of collection.featureReports) {
      if (reportBytes(report) < 0) return null;
      if (report.reportId === 0) featureZeroCount++;
    }
    if (collection.usagePage === 0xff60 && collection.usage === 0x61) {
      if (
        protectedNode ||
        collection.inputReports.length !== 1 ||
        collection.outputReports.length !== 1 ||
        collection.featureReports.length !== 0 ||
        collection.inputReports[0].reportId !== 0 ||
        collection.outputReports[0].reportId !== 0 ||
        reportBytes(collection.inputReports[0]) !== NAPE_REPORT_BYTES ||
        reportBytes(collection.outputReports[0]) !== NAPE_REPORT_BYTES
      )
        return null;
      channelCount++;
    }
    queue.push(
      ...collection.children.map(child => ({
        collection: child,
        depth: depth + 1,
        protectedParent: protectedNode
      }))
    );
  }
  if (channelCount !== 1 || inputZeroCount !== 1 || outputZeroCount !== 1 || featureZeroCount !== 0)
    return null;
  return {
    adapterId: 'keychron-nape-pro',
    model: candidate.model,
    vendorId: 0x3434,
    productId: candidate.productId,
    connection: candidate.connection,
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [
      NAPE_PRODUCT_SOURCE,
      NAPE_PRODUCT_API_SOURCE,
      NAPE_DEFINITION_SOURCE,
      NAPE_LAUNCHER_SOURCE,
      ...(candidate.connection === 'receiver' ? [NAPE_RECEIVER_API_SOURCE] : [])
    ]
  };
}

/** Reads that saw the device change keep the session and need a new read before the next edit. */
const CHANGED = { keepSession: true, refresh: true };
type BindingDomain = 'buttonKeymaps' | 'encoderKeymaps' | 'gestures';
/** The reply an exchange waits for. */
interface ExpectedReply {
  command: number;
  subcommand?: number;
  optional: boolean;
  matches?: (data: Uint8Array) => boolean;
}

class Session extends HidSession<NapeDeviceState, NapeSnapshot> implements NapeSession {
  private readonly bindingIssues = new Map<BindingDomain, string>();

  constructor(
    device: HidTransport,
    private readonly match: NapeAdapterMatch,
    options: NapeSessionOptions
  ) {
    super(device, options, { label: 'Nape', timeoutMs: options.timeoutMs ?? 1800, input: 'construct' });
  }

  protected identityHolds(): boolean {
    const current = matchNapeAdapter(this.device);
    return (
      !!current && current.productId === this.match.productId && current.connection === this.match.connection
    );
  }

  /** The copied reply, a reply of the wrong length, or undefined when the report answers another command. */
  private reply(
    input: InputReport,
    expected: ExpectedReply
  ): { value: DataView } | { error: DeviceError } | undefined {
    if (input.reportId !== 0) return undefined;
    if (!(input.data instanceof DataView) || input.data.byteLength !== NAPE_REPORT_BYTES) {
      if (expected.optional) return { error: this.fail('unavailable', 'Nape reply length mismatch.') };
      throw this.fail('protocol', 'Nape reply length mismatch.');
    }
    const data = new Uint8Array(input.data.buffer, input.data.byteOffset, input.data.byteLength);
    if (
      data[0] !== expected.command ||
      (expected.subcommand !== undefined && data[1] !== expected.subcommand)
    )
      return undefined;
    if (expected.matches && !expected.matches(data)) return undefined;
    const copy = Uint8Array.from(data);
    return { value: new DataView(copy.buffer) };
  }

  private exchange(
    packet: Uint8Array<ArrayBuffer>,
    command: number,
    subcommand?: number,
    optional = false,
    matches?: (data: Uint8Array) => boolean
  ): Promise<DataView> {
    this.check();
    this.requireOpen();
    const expected: ExpectedReply = { command, subcommand, optional, matches };
    // A failed optional read wins over a reply that also arrived; both wait for the send to finish.
    return this.request({
      send: () => this.device.sendReport!(0, packet),
      accept: input => this.reply(input, expected),
      onTimeout: sent =>
        optional && sent ? { error: this.fail('timeout', 'Nape optional mapping read timed out.') } : 'end'
    });
  }

  private query(command: number, subcommand?: number, values: readonly number[] = []): Promise<DataView> {
    return this.exchange(encodeNapeCommand(command, subcommand, values), command, subcommand);
  }

  private async optionalBinding<T>(domain: BindingDomain, read: () => Promise<T>): Promise<T | undefined> {
    if (this.bindingIssues.has(domain)) return undefined;
    try {
      return await read();
    } catch (error) {
      this.check();
      this.bindingIssues.set(domain, error instanceof Error ? error.message : String(error));
      return undefined;
    }
  }

  private omitUnavailable(snapshot: NapeSnapshot): void {
    for (const domain of this.bindingIssues.keys()) delete snapshot[domain];
  }

  private async readSnapshot(): Promise<NapeSnapshot> {
    this.check();
    const receiver =
      this.match.connection === 'receiver'
        ? decodeNapeReceiver(await this.query(NAPE_COMMAND.receiver))
        : undefined;
    const firmware = decodeNapeFirmware(await this.query(NAPE_COMMAND.firmware));
    const layerCount = decodeNapeLayerCount(await this.query(NAPE_COMMAND.layerCount));
    const currentLayer = decodeNapeCurrentLayer(await this.query(NAPE_COMMAND.currentLayer));
    if (currentLayer >= layerCount)
      throw this.fail('protocol', 'Nape current layer exceeds the reported layer count.');
    const currentOrientation = decodeNapeOrientation(
      await this.query(NAPE_COMMAND.user, NAPE_COMMAND.orientationGet),
      NAPE_COMMAND.orientationGet
    );
    const layerOrientations: number[] = [];
    for (let layer = 0; layer < layerCount; layer++)
      layerOrientations.push(
        decodeNapeOrientation(
          await this.query(NAPE_COMMAND.user, NAPE_COMMAND.layerOrientationGet, [layer]),
          NAPE_COMMAND.layerOrientationGet
        )
      );
    if (currentOrientation !== layerOrientations[currentLayer])
      throw this.fail('protocol', 'Nape current orientation does not match the active layer.');
    const dpiGearCount = decodeNapeDpiGearCount(
      await this.query(NAPE_COMMAND.user, NAPE_COMMAND.dpiGearCountGet)
    );
    const activeDpiStage = decodeNapeActiveDpiStage(
      await this.query(NAPE_COMMAND.user, NAPE_COMMAND.dpiStageGet)
    );
    if (activeDpiStage >= dpiGearCount)
      throw this.fail('protocol', 'Nape active DPI stage exceeds the reported gear count.');
    const dpiStages: number[] = [];
    for (let stage = 0; stage < dpiGearCount; stage++)
      dpiStages.push(
        decodeNapeDpiValue(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.dpiValueGet, [stage]))
      );
    const polling = decodeNapePolling(await this.query(NAPE_COMMAND.user, NAPE_COMMAND.pollingGet));
    const buttonKeymaps = await this.optionalBinding('buttonKeymaps', async () => {
      const rows: number[][] = [];
      for (let layer = 0; layer < layerCount; layer++)
        rows.push(
          decodeNapeKeys(
            await this.exchange(
              encodeNapeKeysRead(layer),
              NAPE_BINDING_COMMAND.keysGet,
              undefined,
              true,
              data => ((data[1] << 8) | data[2]) === layer * 14
            ),
            layer
          )
        );
      return rows;
    });
    const encoderKeymaps = await this.optionalBinding('encoderKeymaps', async () => {
      const rows: number[][] = [];
      for (let layer = 0; layer < layerCount; layer++) {
        const row: number[] = [];
        for (let direction = 0; direction < 2; direction++)
          row.push(
            decodeNapeEncoder(
              await this.exchange(
                encodeNapeEncoderRead(layer, direction),
                NAPE_BINDING_COMMAND.encoderGet,
                undefined,
                true,
                data => data[1] === layer && data[2] === 0 && data[3] === direction
              ),
              layer,
              direction
            )
          );
        rows.push(row);
      }
      return rows;
    });
    const gestures = await this.optionalBinding('gestures', async () =>
      decodeNapeGestures(
        await this.exchange(encodeNapeGesturesRead(), 0xa7, NAPE_BINDING_COMMAND.gestureGet, true)
      )
    );
    if (
      receiver &&
      JSON.stringify(receiver) !== JSON.stringify(decodeNapeReceiver(await this.query(NAPE_COMMAND.receiver)))
    )
      throw this.fail(
        'changed-during-read',
        'Nape receiver identity changed during reading. Refresh settings.',
        CHANGED
      );
    return {
      connection: this.match.connection,
      firmware,
      layerCount,
      currentLayer,
      currentOrientation,
      layerOrientations,
      dpiGearCount,
      activeDpiStage,
      dpiStages,
      polling,
      ...(receiver ? { receiver } : {}),
      ...(buttonKeymaps ? { buttonKeymaps } : {}),
      ...(encoderKeymaps ? { encoderKeymaps } : {}),
      ...(gestures ? { gestures } : {})
    };
  }

  private async stableSnapshot(): Promise<NapeSnapshot> {
    const before = await this.readSnapshot();
    const after = await this.readSnapshot();
    this.omitUnavailable(before);
    this.omitUnavailable(after);
    if (napeSnapshotKey(before) !== napeSnapshotKey(after))
      throw this.fail(
        'changed-during-read',
        'Nape settings changed during reading. Refresh settings.',
        CHANGED
      );
    return after;
  }

  private publish(snapshot: NapeSnapshot): NapeDeviceState {
    this.check();
    const receiver = snapshot.connection === 'receiver';
    const dpi = snapshot.dpiStages[snapshot.activeDpiStage];
    const rate = receiver ? snapshot.polling.receiverRate : snapshot.polling.usbRate;
    const options = receiver ? snapshot.polling.receiverOptions : snapshot.polling.usbOptions;
    const state: NapeDeviceState = {
      adapterId: 'keychron-nape-pro',
      model: 'Keychron Nape Pro',
      protocolVersion: 'Keychron Nape A7',
      connection: snapshot.connection,
      hardwareVerified: false,
      identityVerified: false,
      writeMode: 'experimental-device',
      evidenceLevel: 'source-reviewed-synthetic-tested',
      settingsTarget: `nape-layer:${snapshot.currentLayer}`,
      dpi: {
        current: dpi,
        ...NAPE_DPI,
        editableStages: snapshot.dpiStages.map((_value, index) => index + 1)
      },
      activeDpiStage: {
        current: snapshot.activeDpiStage + 1,
        options: snapshot.dpiStages.map((_value, index) => index + 1)
      },
      pollingRate: { current: rate, options: [...options] },
      pollingTransport: receiver ? 'receiver' : 'usb',
      orientation: {
        current: snapshot.currentOrientation,
        options: [0, 45, 90, 135, 180, 225, 270, 315],
        layers: snapshot.layerOrientations.map((degrees, index) => ({ layer: index + 1, degrees }))
      },
      settingGroups: [
        {
          id: 'trackballOrientation',
          label: {
            zh: `轨迹球方向（第 ${snapshot.currentLayer + 1} 层）`,
            en: `Trackball orientation (layer ${snapshot.currentLayer + 1})`
          },
          section: 'performance',
          fields: [
            {
              key: 'degrees',
              label: { zh: '方向', en: 'Orientation' },
              kind: 'number',
              current: snapshot.currentOrientation,
              options: [0, 45, 90, 135, 180, 225, 270, 315],
              optionLabels: Object.fromEntries(
                [0, 45, 90, 135, 180, 225, 270, 315].map(degrees => [
                  degrees,
                  { zh: `${degrees}°`, en: `${degrees}°` }
                ])
              )
            }
          ]
        },
        {
          id: 'activeLayer',
          label: { zh: '活动层', en: 'Active layer' },
          section: 'performance',
          draftScope: 'device',
          fields: [
            {
              key: 'layer',
              label: { zh: '层', en: 'Layer' },
              kind: 'number',
              current: snapshot.currentLayer + 1,
              options: snapshot.layerOrientations.map((_degrees, index) => index + 1)
            }
          ]
        },
        ...napeBindingGroups(snapshot)
      ],
      telemetry: {
        firmware: snapshot.firmware,
        dpiX: dpi,
        dpiY: dpi,
        dpiStages: snapshot.dpiStages.map(value => ({ x: value, y: value })),
        activeStage: snapshot.activeDpiStage + 1,
        pollingRateHz: rate
      }
    };
    if (this.bindingIssues.size)
      state.featureIssues = [...this.bindingIssues].map(([domain, message]) => ({
        feature: 'buttons',
        kind: 'read',
        message: `${domain}: ${message}`
      }));
    return this.showState(state, snapshot);
  }

  connect(): Promise<NapeDeviceState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.publish(await this.stableSnapshot());
    });
  }

  read(): Promise<NapeDeviceState> {
    return this.enqueue(async () => {
      this.bindingIssues.clear();
      return this.publish(await this.stableSnapshot());
    });
  }

  /** The queued part of every write: re-read, build the frame, send it and verify it with an independent read. */
  private async write(
    shown: string,
    build: (snapshot: NapeSnapshot) => { packet: Uint8Array<ArrayBuffer>; expected: NapeSnapshot },
    ack?: { command: number; subcommand?: number; matches?: (data: Uint8Array) => boolean }
  ): Promise<NapeDeviceState> {
    const stale = () => {
      this.refreshRequired = true;
      return this.fail(
        'stale',
        'Nape settings changed since display. Explicitly refresh before applying.',
        CHANGED
      );
    };
    if (!this.shown || this.refreshRequired || napeSnapshotKey(this.shown) !== shown) throw stale();
    let before: NapeSnapshot;
    try {
      before = await this.stableSnapshot();
    } catch (error) {
      if (error instanceof DeviceError && error.code === 'changed-during-read') throw stale();
      throw error;
    }
    if (napeSnapshotKey(before) !== shown) {
      this.publish(before);
      throw stale();
    }
    const { packet, expected } = build(before);
    if (napeSnapshotKey(before) === napeSnapshotKey(expected)) return this.publish(before);
    // ACKs never replace independent GET verification.
    await this.sending(async () => {
      if (ack) await this.exchange(packet, ack.command, ack.subcommand, false, ack.matches);
      else
        await this.io(() => this.device.sendReport!(0, packet), {
          timeoutText: 'Nape write timed out. Reconnect before retrying.'
        });
    });
    const after = await this.verifying(() => this.stableSnapshot()).catch(error => {
      throw this.fail(
        'write-unconfirmed',
        `Nape post-write snapshot failed: ${error instanceof Error ? error.message : String(error)}`
      );
    });
    const missing = (['buttonKeymaps', 'encoderKeymaps', 'gestures'] as const).filter(
      domain => expected[domain] && !after[domain]
    );
    if (missing.length) {
      this.omitUnavailable(expected);
      if (napeSnapshotKey(after) !== napeSnapshotKey(expected))
        throw this.fail('readback-mismatch', 'Nape readback mismatch outside the unavailable mapping.');
      this.publish(after);
      this.refreshRequired = true;
      throw this.fail(
        'write-unconfirmed',
        `Nape write was sent, but ${missing.join(', ')} readback is unavailable. Refresh before applying again; the write was not retried.`,
        CHANGED
      );
    }
    if (napeSnapshotKey(after) !== napeSnapshotKey(expected))
      throw this.fail('readback-mismatch', 'Nape setting readback mismatch or another setting changed.');
    return this.publish(after);
  }

  setDpi(value: number, consent?: { confirm: true }): Promise<NapeDeviceState> {
    return this.writeSetting({ setting: 'dpi' }, consent, () => {
      if (!validNapeDpi(value))
        throw this.fail('invalid-value', 'Nape DPI must be 400–4000 in steps of 50.', {
          keepSession: true,
          setting: 'dpi'
        });
      if (!this.shown)
        throw this.fail('not-connected', 'Connect the Nape device first.', {
          keepSession: true,
          setting: 'dpi'
        });
      const stage = this.shown.activeDpiStage;
      return this.dpiStageWrite(stage, value);
    });
  }

  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<NapeDeviceState> {
    return this.writeSetting({ setting: 'dpiStage', item: stage }, consent, () => {
      if (!this.shown)
        throw this.fail('not-connected', 'Connect the Nape device first.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      if (!Number.isInteger(stage) || stage < 1 || stage > this.shown.dpiGearCount || !validNapeDpi(value))
        throw this.fail('invalid-value', 'Unsupported Nape DPI stage or value.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      return this.dpiStageWrite(stage - 1, value);
    });
  }

  /** The queued write that stores `value` in the zero-based `stage`. */
  private dpiStageWrite(stage: number, value: number): () => Promise<NapeDeviceState> {
    const shown = napeSnapshotKey(this.shown!);
    encodeNapeDpiStageValue(stage, value);
    return () =>
      this.write(shown, snapshot => {
        if (stage >= snapshot.dpiGearCount)
          throw this.fail('stale', 'Nape DPI stage is no longer available. Refresh settings.', CHANGED);
        const expected = structuredClone(snapshot);
        expected.dpiStages[stage] = value;
        return { packet: encodeNapeDpiStageValue(stage, value), expected };
      });
  }

  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<NapeDeviceState> {
    return this.writeSetting({ setting: 'activeDpiStage', item: stage }, consent, () => {
      if (!this.shown)
        throw this.fail('not-connected', 'Connect the Nape device first.', {
          keepSession: true,
          setting: 'activeDpiStage'
        });
      if (!Number.isInteger(stage) || stage < 1 || stage > this.shown.dpiGearCount)
        throw this.fail('invalid-value', 'Unsupported Nape active DPI stage.', {
          keepSession: true,
          setting: 'activeDpiStage'
        });
      const target = stage - 1,
        shown = napeSnapshotKey(this.shown);
      encodeNapeActiveDpiStage(target);
      return () =>
        this.write(shown, snapshot => {
          if (target >= snapshot.dpiGearCount)
            throw this.fail('stale', 'Nape DPI stage is no longer available. Refresh settings.', CHANGED);
          const expected = structuredClone(snapshot);
          expected.activeDpiStage = target;
          return { packet: encodeNapeActiveDpiStage(target), expected };
        });
    });
  }

  setPollingRate(value: number, consent?: { confirm: true }): Promise<NapeDeviceState> {
    return this.writeSetting({ setting: 'pollingRate' }, consent, () => {
      const exponent = napePollingExponent(value);
      if (!this.shown)
        throw this.fail('not-connected', 'Connect the Nape device first.', {
          keepSession: true,
          setting: 'pollingRate'
        });
      const displayedMask =
        this.shown.connection === 'receiver' ? this.shown.polling.receiverMask : this.shown.polling.usbMask;
      if (!(displayedMask & (1 << exponent)))
        throw this.fail('invalid-value', 'Polling rate is not present in the Nape transport table.', {
          keepSession: true,
          setting: 'pollingRate'
        });
      const shown = napeSnapshotKey(this.shown);
      return () =>
        this.write(shown, snapshot => {
          const receiver = snapshot.connection === 'receiver';
          const mask = receiver ? snapshot.polling.receiverMask : snapshot.polling.usbMask;
          if (!(mask & (1 << exponent)))
            throw this.fail('invalid-value', 'Polling rate is not present in the Nape transport table.', {
              setting: 'pollingRate'
            });
          const expected = structuredClone(snapshot);
          if (receiver) {
            expected.polling.receiverExponent = exponent;
            expected.polling.receiverRate = value;
          } else {
            expected.polling.usbExponent = exponent;
            expected.polling.usbRate = value;
          }
          return {
            packet: encodeNapePolling(
              receiver ? snapshot.polling.usbExponent : exponent,
              receiver ? exponent : snapshot.polling.receiverExponent
            ),
            expected
          };
        });
    });
  }

  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<NapeDeviceState> {
    return this.writeSetting({ setting: 'settingGroup', item: id }, consent, () => {
      if (typeof id === 'string' && id.startsWith('nape-')) {
        if (!this.shown)
          throw this.fail('not-connected', 'Connect the Nape device first.', {
            keepSession: true,
            setting: 'settingGroup'
          });
        const plan = napeBindingPlan(this.shown, id, values);
        const selected = { ...values },
          shown = napeSnapshotKey(this.shown);
        return () => this.write(shown, snapshot => napeBindingPlan(snapshot, id, selected), plan.ack);
      }
      const field = id === 'trackballOrientation' ? 'degrees' : id === 'activeLayer' ? 'layer' : undefined;
      if (
        !field ||
        !values ||
        Array.isArray(values) ||
        Object.keys(values).length !== 1 ||
        !Object.prototype.hasOwnProperty.call(values, field)
      ) {
        throw this.fail('invalid-value', 'Unsupported Nape setting group.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      }
      if (!this.shown)
        throw this.fail('not-connected', 'Connect the Nape device first.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      if (id === 'activeLayer') {
        const requested = values.layer;
        if (!Number.isInteger(requested) || requested < 1 || requested > this.shown.layerCount)
          throw this.fail('invalid-value', 'Unsupported Nape active layer.', {
            keepSession: true,
            setting: 'settingGroup'
          });
        const target = requested - 1,
          shown = napeSnapshotKey(this.shown);
        return () =>
          this.write(
            shown,
            snapshot => {
              if (target >= snapshot.layerCount || snapshot.layerOrientations.length !== snapshot.layerCount)
                throw this.fail('stale', 'Nape layer table changed. Refresh settings.', CHANGED);
              const expected = structuredClone(snapshot);
              expected.currentLayer = target;
              expected.currentOrientation = expected.layerOrientations[target];
              return { packet: encodeNapeLayer(target), expected };
            },
            { command: NAPE_COMMAND.user, subcommand: NAPE_COMMAND.layerSet }
          );
      }
      const degrees = values.degrees;
      encodeNapeOrientation(this.shown.currentLayer, degrees);
      const layer = this.shown.currentLayer,
        shown = napeSnapshotKey(this.shown);
      return () =>
        this.write(shown, snapshot => {
          if (
            snapshot.currentLayer !== layer ||
            snapshot.currentOrientation !== snapshot.layerOrientations[layer]
          ) {
            throw this.fail('stale', 'Nape active layer or orientation changed. Refresh settings.', CHANGED);
          }
          const expected = structuredClone(snapshot);
          expected.currentOrientation = degrees;
          expected.layerOrientations[layer] = degrees;
          return { packet: encodeNapeOrientation(layer, degrees), expected };
        });
    });
  }
}

export function createNapeSession(device: HidDevice, options: NapeSessionOptions = {}): NapeSession {
  const match = matchNapeAdapter(device);
  const hid = requireTransport(device, ['output', 'input']);
  if (!match || !hid) {
    throw new DeviceError('unsupported', 'No reviewed Keychron Nape Pro control interface.');
  }
  return new Session(hid, match, options);
}

export { NAPE_CANDIDATES };
