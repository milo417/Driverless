import type { HidCollection, HidDevice, HidReport } from '../hid';
import type { DeviceRuntimeState } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport, type InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { KEYCHRON_CANDIDATES, KEYCHRON_M6_SOURCE } from './keychron-candidates';
import {
  decodeKeychronReceiver,
  decodeKeychronSleep,
  decodeKeychronStatus,
  encodeKeychronReceiver,
  encodeKeychronSleepRead,
  encodeKeychronStatus,
  encodeKeychronWrite,
  keychronConfigurationKey,
  validKeychronDpi,
  KEYCHRON_M6_DPI,
  KEYCHRON_M6_RATES,
  type KeychronM6Status,
  type KeychronM6Operation
} from './keychron-codec';

const KEYCHRON_LAUNCHER_SOURCE = 'https://launcher.keychron.com/main.66f2309431d82464.js';

export interface KeychronM6Match {
  adapterId: 'keychron-m6-config';
  vendorId: number;
  productId: number;
  model: string;
  connection: 'wired' | 'receiver';
  writeMode: 'experimental-device';
  hardwareVerified: false;
  evidence: string[];
  settingsOutputBytes: number;
  settingsInputBytes: number;
}
export interface KeychronM6Options {
  timeoutMs?: number;
  hidApi?: HidHost;
}
export interface KeychronM6Session extends EventTarget {
  connect(): Promise<DeviceRuntimeState>;
  read(): Promise<DeviceRuntimeState>;
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setSleepTimeout(minutes: number, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState>;
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState>;
  cancel(): void;
  disconnect(): Promise<void>;
}
function byteLength(report: HidReport): number {
  if (!report || !Array.isArray(report.items) || !report.items.length || report.items.length > 64) return -1;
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
export function matchKeychronAdapter(device: HidDevice): KeychronM6Match | null {
  if (!device || !Array.isArray(device.collections) || device.collections.length > 64) return null;
  const model = KEYCHRON_CANDIDATES.find(
    row => device.vendorId === row.vendorId && device.productId === row.productId
  );
  if (!model) return null;
  const queue: { node: HidCollection; depth: number; protectedParent: boolean }[] = device.collections.map(
    node => ({ node, depth: 0, protectedParent: false })
  );
  const counts = new Map<number, number>();
  let visited = 0,
    controlCollections = 0,
    match: { out: number; input: number } | undefined;
  while (queue.length) {
    const { node, depth, protectedParent } = queue.shift()!;
    if (
      ++visited > 64 ||
      depth > 8 ||
      !node ||
      !Array.isArray(node.children) ||
      !Array.isArray(node.inputReports) ||
      !Array.isArray(node.outputReports) ||
      !Array.isArray(node.featureReports) ||
      !Number.isInteger(node.usagePage) ||
      node.usagePage < 0 ||
      node.usagePage > 65535 ||
      !Number.isInteger(node.usage) ||
      node.usage < 0 ||
      node.usage > 65535
    )
      return null;
    const protectedNode = protectedParent || node.usagePage < 0xff00;
    if (node.usagePage === 0xffc1 && node.usage === 1) controlCollections++;
    for (const reports of [node.inputReports, node.outputReports, node.featureReports])
      for (const report of reports) {
        if (!report) return null;
        if ([0xb3, 0xb4, 0xb5, 0xb6].includes(report.reportId))
          counts.set(report.reportId, (counts.get(report.reportId) ?? 0) + 1);
      }
    const input = node.inputReports.find(r => r.reportId === 0xb4),
      output = node.outputReports.find(r => r.reportId === 0xb3);
    const setInput = node.inputReports.find(r => r.reportId === 0xb6),
      setOutput = node.outputReports.find(r => r.reportId === 0xb5);
    if (
      !protectedNode &&
      node.usagePage === 0xffc1 &&
      node.usage === 1 &&
      input &&
      output &&
      setInput &&
      setOutput
    ) {
      const out = byteLength(setOutput),
        ack = byteLength(setInput);
      if (
        byteLength(input) !== 63 ||
        byteLength(output) !== 63 ||
        out < 20 ||
        out > 63 ||
        ack < (model.connection === 'receiver' ? 17 : 3) ||
        ack > 63 ||
        match
      )
        return null;
      match = { out, input: ack };
    }
    queue.push(...node.children.map(node => ({ node, depth: depth + 1, protectedParent: protectedNode })));
  }
  if (!match || controlCollections !== 1 || [0xb3, 0xb4, 0xb5, 0xb6].some(id => counts.get(id) !== 1))
    return null;
  return {
    ...model,
    adapterId: 'keychron-m6-config',
    writeMode: 'experimental-device',
    hardwareVerified: false,
    evidence: [KEYCHRON_M6_SOURCE, KEYCHRON_LAUNCHER_SOURCE],
    settingsOutputBytes: match.out,
    settingsInputBytes: match.input
  };
}
/** A sleep read that failed. The family records the gap and keeps reading. */
class OptionalSleepRead extends DeviceError {
  constructor(message: string) {
    super('unavailable', message);
  }
}
/** Reads that saw the device change keep the session and need a new read before the next edit. */
const CHANGED = { keepSession: true, refresh: true };
/** The reply an exchange waits for. */
interface ExpectedReply {
  report: number;
  length: number;
  commands: number[];
  matcher?: (value: DataView) => boolean;
  optionalSleep: boolean;
}
/** What an edit changes, as the write gate names it. */
function operationTarget(operation: KeychronM6Operation, value: number, stage?: number): WriteTarget {
  switch (operation) {
    case 'dpi':
      return { setting: 'dpi' };
    case 'dpi-stage':
      return { setting: 'dpiStage', item: stage };
    case 'active-stage':
      return { setting: 'activeDpiStage', item: value };
    case 'polling-rate':
      return { setting: 'pollingRate' };
    case 'sleep-timeout':
      return { setting: 'sleepTimeout' };
    case 'lift-off-distance':
      return { setting: 'liftOffDistance' };
    case 'motion-sync':
      return { setting: 'motionSync' };
    case 'angle-snapping':
      return { setting: 'angleSnapping' };
    case 'ripple-control':
      return { setting: 'settingGroup', item: 'keychron-ripple' };
  }
}
class Session extends HidSession<DeviceRuntimeState, KeychronM6Status> implements KeychronM6Session {
  private sleepReadIssue?: string;
  constructor(
    device: HidTransport,
    private readonly match: KeychronM6Match,
    options: KeychronM6Options
  ) {
    super(device, options, { label: 'Keychron', timeoutMs: options.timeoutMs ?? 1500, input: 'construct' });
  }
  protected identityHolds(): boolean {
    const current = matchKeychronAdapter(this.device);
    return (
      !!current &&
      current.productId === this.match.productId &&
      current.settingsInputBytes === this.match.settingsInputBytes &&
      current.settingsOutputBytes === this.match.settingsOutputBytes
    );
  }
  /** The copied reply, a reply of the wrong length, or undefined when the report answers another command. */
  private reply(
    input: InputReport,
    expected: ExpectedReply
  ): { value: DataView } | { error: DeviceError } | undefined {
    if (input.reportId !== expected.report) return undefined;
    if (!(input.data instanceof DataView) || input.data.byteLength !== expected.length) {
      if (expected.optionalSleep) return { error: new OptionalSleepRead('Keychron reply length mismatch.') };
      throw this.fail('protocol', 'Keychron reply length mismatch.');
    }
    if (
      expected.matcher ? !expected.matcher(input.data) : !expected.commands.includes(input.data.getUint8(0))
    )
      return undefined;
    const bytes = Uint8Array.from(
      new Uint8Array(input.data.buffer, input.data.byteOffset, input.data.byteLength)
    );
    return { value: new DataView(bytes.buffer) };
  }
  private exchange(
    report: number,
    response: number,
    length: number,
    commands: number[],
    packet: Uint8Array<ArrayBuffer>,
    matcher?: (value: DataView) => boolean,
    optionalSleep = false
  ): Promise<DataView> {
    this.check();
    this.requireOpen();
    const expected: ExpectedReply = { report: response, length, commands, matcher, optionalSleep };
    // A failed sleep read wins over a reply that also arrived; both wait for the send to finish.
    return this.request({
      send: () => this.device.sendReport!(report, packet),
      accept: input => this.reply(input, expected),
      onTimeout: sent =>
        optionalSleep && sent ? { error: new OptionalSleepRead('Keychron communication timed out.') } : 'end'
    });
  }
  private async receiverIdentity() {
    return decodeKeychronReceiver(
      await this.exchange(0xb5, 0xb6, this.match.settingsInputBytes, [3], encodeKeychronReceiver())
    );
  }
  private async sleepTimeout(): Promise<number> {
    return decodeKeychronSleep(
      await this.exchange(
        0xb5,
        0xb6,
        this.match.settingsInputBytes,
        [0x0a],
        encodeKeychronSleepRead(),
        undefined,
        true
      )
    );
  }
  private async status(): Promise<KeychronM6Status> {
    const receiver = this.match.connection === 'receiver' ? await this.receiverIdentity() : undefined;
    const status = decodeKeychronStatus(await this.exchange(0xb3, 0xb4, 63, [6], encodeKeychronStatus()));
    if (!this.sleepReadIssue) {
      try {
        if (status.raw[18] !== (await this.sleepTimeout()))
          throw new OptionalSleepRead('Keychron sleep setting changed during reading. Refresh settings.');
      } catch (error) {
        if (!(error instanceof OptionalSleepRead)) throw error;
        this.sleepReadIssue = error.message;
      }
    }
    if (this.sleepReadIssue) delete status.sleepMinutes;
    if (receiver) {
      const after = await this.receiverIdentity();
      if (
        receiver.raw.length !== after.raw.length ||
        receiver.raw.some((byte, index) => byte !== after.raw[index])
      )
        throw this.fail(
          'changed-during-read',
          'Keychron paired identity changed during reading. Refresh settings.',
          CHANGED
        );
      status.receiver = after;
    }
    return status;
  }
  private async consistentStatus(): Promise<KeychronM6Status> {
    const first = await this.status(),
      second = await this.status();
    if (keychronConfigurationKey(first) !== keychronConfigurationKey(second))
      throw this.fail(
        'changed-during-read',
        'Keychron settings changed during reading. Refresh settings.',
        CHANGED
      );
    return second;
  }
  private publish(status: KeychronM6Status): DeviceRuntimeState {
    this.check();
    const dpi = status.stages[status.activeStage];
    const state: DeviceRuntimeState & { identityVerified: false; evidenceLevel: string } = {
      adapterId: 'keychron-m6-config',
      model: this.match.model,
      protocolVersion: 'Keychron M6 B3/B5',
      hardwareVerified: false,
      identityVerified: false,
      writeMode: 'experimental-device',
      connection: this.match.connection,
      evidenceLevel: 'source-reviewed-synthetic-tested',
      ...(dpi === undefined
        ? {}
        : {
            dpi: {
              current: dpi,
              ...KEYCHRON_M6_DPI,
              axes: 'xy' as const,
              editableStages: status.stages.map((_value, index) => index + 1)
            },
            activeDpiStage: {
              current: status.activeStage + 1,
              options: status.stages.map((_value, index) => index + 1)
            }
          }),
      ...(status.rate === undefined
        ? {}
        : {
            pollingRate: {
              current: status.rate,
              options: [...new Set(status.pollingCodes.map(code => KEYCHRON_M6_RATES[code]))]
            }
          }),
      ...(status.lod === undefined
        ? {}
        : {
            liftOffDistance: { current: status.lod, options: [1, 2] },
            motionSync: { current: !!(status.raw[15] & 0x10) },
            angleSnapping: { current: !!(status.raw[15] & 0x08) },
            settingGroups: [
              {
                id: 'keychron-ripple',
                label: { zh: '波纹抑制', en: 'Ripple control' },
                section: 'performance' as const,
                fields: [
                  {
                    key: 'enabled',
                    label: { zh: '启用', en: 'Enabled' },
                    kind: 'boolean' as const,
                    current: Number(!!(status.raw[15] & 0x04))
                  }
                ]
              }
            ]
          }),
      ...(status.sleepMinutes === undefined
        ? {}
        : { sleepTimeout: { current: status.sleepMinutes, min: 1, max: 240, step: 1 } }),
      featureIssues: [
        ...(this.sleepReadIssue ? [{ feature: 'power' as const, message: this.sleepReadIssue }] : []),
        ...(dpi === undefined
          ? [{ feature: 'dpi' as const, message: 'Keychron DPI values or active stage are unavailable.' }]
          : []),
        ...(status.rate === undefined
          ? [
              {
                feature: 'polling-rate' as const,
                message: 'Keychron polling table contains an unknown value or index.'
              }
            ]
          : [])
      ],
      telemetry: {
        ...(dpi === undefined
          ? {}
          : {
              dpiX: dpi,
              dpiY: dpi,
              dpiStages: status.stages.map(x => ({ x, y: x })),
              activeStage: status.activeStage + 1
            }),
        pollingRateHz: status.rate,
        ...(status.batteryPercent === undefined ? {} : { batteryPercent: status.batteryPercent }),
        charging: status.charging
      }
    };
    if (!state.featureIssues?.length) delete state.featureIssues;
    return this.showState(state, status);
  }
  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.publish(await this.consistentStatus());
    });
  }
  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      this.sleepReadIssue = undefined;
      return this.publish(await this.consistentStatus());
    });
  }
  private set(
    operation: KeychronM6Operation,
    value: number,
    consent?: { confirm: true },
    stage?: number
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting(operationTarget(operation, value, stage), consent, () => {
      const invalid =
        operation === 'active-stage'
          ? !Number.isInteger(value) || value < 1 || value > 5
          : operation === 'polling-rate'
            ? !KEYCHRON_M6_RATES.some(rate => rate === value)
            : operation === 'sleep-timeout'
              ? !Number.isInteger(value) || value < 1 || value > 240
              : operation === 'lift-off-distance'
                ? ![1, 2].includes(value)
                : ['motion-sync', 'angle-snapping', 'ripple-control'].includes(operation)
                  ? ![0, 1].includes(value)
                  : !validKeychronDpi(value);
      if (invalid)
        throw this.fail('invalid-value', 'Unsupported Keychron setting value.', { keepSession: true });
      if (operation === 'dpi-stage' && (!Number.isInteger(stage) || stage! < 1 || stage! > 5))
        throw this.fail('invalid-value', 'Unsupported Keychron DPI stage.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      const shown = this.shown ? keychronConfigurationKey(this.shown) : undefined;
      const encodedValue = operation === 'active-stage' ? value - 1 : value,
        encodedStage = stage === undefined ? undefined : stage - 1;
      if (this.shown) encodeKeychronWrite(this.shown, operation, encodedValue, encodedStage);
      return async () => {
        if (!this.shown || !shown) throw this.fail('not-connected', 'Connect Keychron M6 first.');
        const stale = () => {
          this.refreshRequired = true;
          return this.fail(
            'stale',
            'Keychron settings changed since display. Explicitly refresh before applying.',
            CHANGED
          );
        };
        if (this.refreshRequired || keychronConfigurationKey(this.shown) !== shown) throw stale();
        let before: KeychronM6Status;
        try {
          before = await this.consistentStatus();
        } catch (error) {
          if (error instanceof DeviceError && error.code === 'changed-during-read') throw stale();
          throw error;
        }
        if (keychronConfigurationKey(before) !== shown) throw stale();
        if (operation === 'sleep-timeout' && before.sleepMinutes === undefined)
          throw this.fail(
            'stale',
            'Keychron sleep readback is unavailable. Refresh before editing sleep.',
            CHANGED
          );
        const { packet, expected } = encodeKeychronWrite(before, operation, encodedValue, encodedStage);
        if (keychronConfigurationKey(expected) === keychronConfigurationKey(before))
          return this.publish(before);
        // B6 is only an opaque notification; it cannot satisfy a B4 status query.
        const ackMatcher =
          operation === 'sleep-timeout'
            ? (view: DataView) =>
                view.getUint8(0) === 0x0a ||
                (view.getUint8(0) === 0xe4 && view.byteLength > 2 && view.getUint8(2) === 0x0a)
            : packet[0] === 0x42
              ? (view: DataView) =>
                  view.getUint8(0) === 0xe4 && view.byteLength > 2 && view.getUint8(2) === 0x42
              : undefined;
        await this.sending(() =>
          this.exchange(
            packet[0] === 0x42 ? 0xb3 : 0xb5,
            packet[0] === 0x42 ? 0xb4 : 0xb6,
            packet[0] === 0x42 ? 63 : this.match.settingsInputBytes,
            [packet[0], 0xe4],
            packet,
            ackMatcher
          )
        );
        const after = await this.verifying(() => this.consistentStatus()).catch(error => {
          throw this.fail(
            'write-unconfirmed',
            `Keychron post-write status failed: ${error instanceof Error ? error.message : String(error)}`
          );
        });
        if (keychronConfigurationKey(after) !== keychronConfigurationKey(expected))
          throw this.fail(
            'readback-mismatch',
            'Keychron setting readback mismatch or another setting changed.'
          );
        if (operation === 'sleep-timeout' && after.sleepMinutes === undefined)
          throw this.fail(
            'write-unconfirmed',
            'Keychron sleep write was sent but independent sleep readback failed. Refresh to inspect the result; the write was not repeated.',
            CHANGED
          );
        return this.publish(after);
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('dpi', value, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('dpi-stage', value, consent, stage);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('active-stage', stage, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('polling-rate', value, consent);
  }
  setSleepTimeout(minutes: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('sleep-timeout', minutes, consent);
  }
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.set('lift-off-distance', value, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return typeof value === 'boolean'
      ? this.set('motion-sync', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a Keychron boolean setting.', {
            keepSession: true,
            setting: 'motionSync'
          })
        );
  }
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<DeviceRuntimeState> {
    return typeof value === 'boolean'
      ? this.set('angle-snapping', Number(value), consent)
      : Promise.reject(
          this.fail('invalid-value', 'Expected a Keychron boolean setting.', {
            keepSession: true,
            setting: 'angleSnapping'
          })
        );
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    if (
      id !== 'keychron-ripple' ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      Object.keys(values).length !== 1 ||
      !Object.hasOwn(values, 'enabled') ||
      ![0, 1].includes(values.enabled)
    )
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Keychron ripple setting.', {
          keepSession: true,
          setting: 'settingGroup'
        })
      );
    return this.set('ripple-control', values.enabled, consent);
  }
}
export function createKeychronSession(device: HidDevice, options: KeychronM6Options = {}): KeychronM6Session {
  const match = matchKeychronAdapter(device),
    output = requireTransport(device, ['output', 'input']);
  if (!match || !output) throw new DeviceError('unsupported', 'No reviewed Keychron M6 control interface.');
  return new Session(output, match, options);
}
