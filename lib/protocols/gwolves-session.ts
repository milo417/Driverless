import type { WriteResult } from './write-result';
import type { HidDevice } from '../hid';
import { hasValidCollectionUsage, reportBytes } from './core/descriptor';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport, type InputReport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { GWOLVES_CANDIDATES, GWOLVES_SOURCE } from './gwolves-candidates';
import {
  GWOLVES_DPI_LIMITS,
  GWOLVES_PROFILE_BYTES,
  GWOLVES_RATES,
  GWOLVES_REPORT_ID,
  decodeGWolvesProfile,
  decodeGWolvesReply,
  readGWolvesProfile,
  encodeGWolvesDpi,
  encodeGWolvesActiveStage,
  encodeGWolvesPolling,
  encodeGWolvesRead,
  sameGWolvesProfile,
  validGWolvesDpiValue,
  type GWolvesDpiValue,
  type GWolvesProfileReading
} from './gwolves-codec';

export interface GwolvesAdapterMatch {
  adapterId: 'gwolves-htx-config';
  model: string;
  vendorId: number;
  productId: number;
  connection: 'wired';
  hardwareVerified: false;
  writeMode: 'experimental-device';
  evidence: string[];
}
export interface GwolvesDeviceState {
  adapterId: 'gwolves-htx-config';
  model: string;
  protocolVersion: string;
  connection: 'wired';
  hardwareVerified: false;
  identityVerified: false;
  /** Every write requires all interpreted fields readable and checks the complete 44-byte image. */
  writeMode: 'experimental-device' | 'read-only';
  evidenceLevel: 'source-reviewed-synthetic-tested';
  dpi: { current: number; min: number; max: number; step: number; axes: 'x'; editableStages: number[] };
  /** Offered only when every interpreted profile field is readable. */
  activeDpiStage?: { current: number; options: number[] };
  /** Absent when the stored polling code is outside the reviewed table. */
  pollingRate?: { current: number; options: number[] };
  /** Omitted entirely when any stage failed to decode: a shortened table would make
   *  the surviving values look like they belong to the wrong stage numbers. */
  telemetry: {
    dpiX: number;
    dpiY: number;
    dpiStages?: { x: number; y: number }[];
    activeStage: number;
    pollingRateHz?: number;
  };
  featureIssues?: {
    feature: 'dpi' | 'polling-rate';
    kind: 'limitation';
    label: { zh: string; en: string };
    message: string;
  }[];
}
export interface GwolvesSessionOptions {
  hidApi?: HidHost;
  timeoutMs?: number;
}
export interface GwolvesSession extends EventTarget {
  connect(): Promise<GwolvesDeviceState>;
  read(): Promise<GwolvesDeviceState>;
  /** Scalar controls edit X only; {x,y} explicitly sets both axes. */
  setDpi(value: GWolvesDpiValue, consent: { confirm: true }): Promise<WriteResult<GwolvesDeviceState>>;
  setDpiStage(
    stage: number,
    value: GWolvesDpiValue,
    consent: { confirm: true }
  ): Promise<WriteResult<GwolvesDeviceState>>;
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<GwolvesDeviceState>>;
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<GwolvesDeviceState>>;
  cancel(): void;
  disconnect(): Promise<void>;
}
export function matchGwolvesAdapter(device: HidDevice): GwolvesAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x33e4 ||
    device.productId !== 0x5618 ||
    !Array.isArray(device.collections) ||
    !device.collections.length ||
    device.collections.length > 32
  )
    return null;
  let channels = 0;
  let inputs = 0;
  let outputs = 0;
  for (const top of device.collections) {
    if (
      !top ||
      !Array.isArray(top.inputReports) ||
      !Array.isArray(top.outputReports) ||
      !Array.isArray(top.children) ||
      !hasValidCollectionUsage(top)
    )
      return null;
    const ins = top.inputReports.filter(report => report?.reportId === 8);
    const outs = top.outputReports.filter(report => report?.reportId === 8);
    inputs += ins.length;
    outputs += outs.length;
    if (
      top.usagePage === 0xff02 &&
      top.usage >= 0 &&
      top.usage <= 65535 &&
      ins.length === 1 &&
      outs.length === 1 &&
      reportBytes(ins[0]) === 16 &&
      reportBytes(outs[0]) === 16
    )
      channels++;
    // Reviewed descriptor shape has no nested control collections. Reject
    // children until their protected usages and report flattening are reviewed.
    if (top.children.length) return null;
  }
  if (channels !== 1 || inputs !== 1 || outputs !== 1) return null;
  return {
    adapterId: 'gwolves-htx-config',
    model: GWOLVES_CANDIDATES[0].model,
    vendorId: device.vendorId,
    productId: device.productId,
    connection: 'wired',
    hardwareVerified: false,
    writeMode: 'experimental-device',
    evidence: [GWOLVES_SOURCE, 'https://github.com/OpenMouse-Project/mouse-protocol/pull/31']
  };
}
type Change =
  | { kind: 'dpi'; value: GWolvesDpiValue; stage?: number }
  | { kind: 'polling'; value: number }
  | { kind: 'active-stage'; stage: number };

class Session extends HidSession<GwolvesDeviceState, Uint8Array> implements GwolvesSession {
  constructor(
    device: HidTransport,
    private readonly match: GwolvesAdapterMatch,
    options: GwolvesSessionOptions
  ) {
    super(device, options, { label: 'G-Wolves', timeoutMs: options.timeoutMs ?? 1800, input: 'construct' });
  }
  protected identityHolds(): boolean {
    return matchGwolvesAdapter(this.device)?.productId === this.match.productId;
  }
  /** The reply to `frame`, or undefined when the input report is an unrelated notification. */
  private reply(input: InputReport, frame: Uint8Array): { value: Uint8Array } | undefined {
    if (input.reportId !== GWOLVES_REPORT_ID) return undefined;
    // Ignore unrelated asynchronous command notifications; a malformed response
    // for this transaction terminates it, instead of becoming a guessed value.
    if (input.data instanceof DataView && input.data.byteLength && input.data.getUint8(0) !== frame[0])
      return undefined;
    this.check();
    const reply = decodeGWolvesReply(input.data, frame);
    return reply ? { value: reply } : undefined;
  }
  private async exchange(frame: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
    this.connected();
    const response = await this.request({
      send: () => {
        this.requireOpen();
        return this.device.sendReport!(GWOLVES_REPORT_ID, frame);
      },
      accept: input => this.reply(input, frame)
    });
    // The reply is only used while the session is still connected.
    this.connected();
    await this.sleep(20);
    return response;
  }
  private async readProfile(): Promise<GWolvesProfileReading> {
    this.connected();
    const bytes = new Uint8Array(GWOLVES_PROFILE_BYTES);
    for (let address = 0; address < bytes.length; address += 10) {
      const length = Math.min(10, bytes.length - address);
      bytes.set(await this.exchange(encodeGWolvesRead(address, length)), address);
    }
    return readGWolvesProfile(bytes);
  }
  private stableProfile(): Promise<GWolvesProfileReading> {
    return this.readStable(
      () => this.readProfile(),
      (before, after) => sameGWolvesProfile(before.bytes, after.bytes),
      () =>
        this.fail('changed-during-read', 'G-Wolves profile changed during the read. Reconnect to refresh.')
    );
  }
  private publish(profile: GWolvesProfileReading): GwolvesDeviceState {
    this.connected();
    const active = profile.stages[profile.activeStage];
    // The selected stage carries the device's current DPI. Without it there is no
    // state worth showing, so this one field stays fatal in both contracts.
    if (!active) throw this.fail('protocol', 'G-Wolves active DPI stage could not be decoded.');
    const degraded = profile.issues.length > 0;
    const state: GwolvesDeviceState = {
      adapterId: 'gwolves-htx-config',
      model: this.match.model,
      protocolVersion: 'G-Wolves EEPROM report 8',
      connection: 'wired',
      hardwareVerified: false,
      identityVerified: false,
      writeMode: degraded ? 'read-only' : 'experimental-device',
      evidenceLevel: 'source-reviewed-synthetic-tested',
      // Every write requires all interpreted fields readable. The complete expected
      // image must preserve unrelated and opaque bytes, including unused records.
      dpi: {
        current: active.x,
        ...GWOLVES_DPI_LIMITS,
        axes: 'x',
        editableStages: degraded ? [] : profile.stages.map((_, index) => index + 1)
      },
      telemetry: { dpiX: active.x, dpiY: active.y, activeStage: profile.activeStage + 1 }
    };
    if (!degraded)
      state.activeDpiStage = {
        current: profile.activeStage + 1,
        options: profile.stages.map((_, index) => index + 1)
      };
    if (profile.stages.every(stage => stage))
      state.telemetry.dpiStages = profile.stages.map(stage => ({ ...stage! }));
    if (profile.pollingRateHz !== null) {
      state.pollingRate = { current: profile.pollingRateHz, options: [...GWOLVES_RATES] };
      state.telemetry.pollingRateHz = profile.pollingRateHz;
    }
    if (degraded)
      state.featureIssues = profile.issues.map(issue =>
        issue.scope === 'polling-rate'
          ? {
              feature: 'polling-rate',
              kind: 'limitation',
              label: { zh: '回报率暂不可读', en: 'Polling rate unreadable' },
              message: `${issue.reason} The stored code is outside the reviewed table, so polling is not shown and writes are refused.`
            }
          : {
              feature: 'dpi',
              kind: 'limitation',
              label: { zh: '部分 DPI 档位暂不可读', en: 'Some DPI stages unreadable' },
              message: `DPI stage ${issue.stage} of ${profile.stages.length}: ${issue.reason} The stage table is withheld so no value is shown against the wrong stage, its bytes are preserved, and every write is refused while it stays undecoded.`
            }
      );
    return this.showState(state, Uint8Array.from(profile.bytes));
  }
  connect(): Promise<GwolvesDeviceState> {
    return this.enqueue(async () => {
      if (!this.state) {
        await this.open();
        this.connected();
      }
      return this.publish(await this.stableProfile());
    });
  }
  read(): Promise<GwolvesDeviceState> {
    return this.enqueue(async () => this.publish(await this.stableProfile()));
  }
  private setValue(
    target: WriteTarget,
    change: Change,
    consent: { confirm: true }
  ): Promise<WriteResult<GwolvesDeviceState>> {
    return this.writeSetting(target, consent, () => {
      let captured: Change;
      switch (change.kind) {
        case 'dpi': {
          if (!validGWolvesDpiValue(change.value))
            throw this.fail('invalid-value', 'Unsupported G-Wolves setting value.', {
              setting: target.setting
            });
          if (!this.state) throw this.fail('not-connected', 'Connect the G-Wolves device first.');
          if (
            change.stage !== undefined &&
            (!Number.isInteger(change.stage) || !this.state.dpi.editableStages.includes(change.stage))
          )
            throw this.fail('unavailable', 'G-Wolves DPI stage is not enabled.', { setting: 'dpiStage' });
          // Capture axes and stage before queuing; caller mutation cannot change a SET.
          const value = change.value;
          captured = {
            kind: 'dpi',
            stage: change.stage,
            value: typeof value === 'number' ? value : { x: value.x, y: value.y }
          };
          break;
        }
        case 'polling':
          if (!GWOLVES_RATES.some(rate => rate === change.value))
            throw this.fail('invalid-value', 'Unsupported G-Wolves setting value.', {
              setting: target.setting
            });
          if (!this.state) throw this.fail('not-connected', 'Connect the G-Wolves device first.');
          captured = { kind: 'polling', value: change.value };
          break;
        case 'active-stage':
          if (!this.state) throw this.fail('not-connected', 'Connect the G-Wolves device first.');
          if (!Number.isInteger(change.stage) || !this.state.activeDpiStage?.options.includes(change.stage))
            throw this.fail('unavailable', 'G-Wolves DPI stage is not enabled.', {
              setting: 'activeDpiStage'
            });
          captured = { kind: 'active-stage', stage: change.stage };
          break;
      }
      const shown = this.shown ? Uint8Array.from(this.shown) : undefined;
      return async () => {
        if (!shown || !this.shown || !sameGWolvesProfile(shown, this.shown))
          throw this.fail(
            'stale',
            'G-Wolves displayed configuration changed while this edit was queued. Refresh before editing again.'
          );
        const reading = await this.stableProfile();
        if (!sameGWolvesProfile(reading.bytes, shown))
          throw this.fail(
            'stale',
            'G-Wolves configuration changed since it was displayed. Reconnect to refresh before editing.'
          );
        // Strict decode at the write boundary, not at display time: the record has to be
        // fully readable right now; unrelated and opaque bytes must remain unchanged.
        const before = decodeGWolvesProfile(reading.bytes);
        let encoded: { frame: Uint8Array<ArrayBuffer>; expected: Uint8Array };
        switch (captured.kind) {
          case 'dpi':
            encoded = encodeGWolvesDpi(before, captured.value, captured.stage);
            break;
          case 'polling':
            encoded = encodeGWolvesPolling(before, captured.value);
            break;
          case 'active-stage':
            encoded = encodeGWolvesActiveStage(before, captured.stage);
            break;
        }
        const { frame, expected } = encoded;
        if (sameGWolvesProfile(before.bytes, expected)) return this.publish(reading);
        await this.sending(() => this.exchange(frame));
        const after = await this.verifying(() => this.stableProfile());
        if (!sameGWolvesProfile(after.bytes, expected))
          throw this.fail(
            'readback-mismatch',
            'G-Wolves configuration readback mismatch. Reconnect to read the device.'
          );
        return this.publish(after);
      };
    });
  }
  setDpi(value: GWolvesDpiValue, consent: { confirm: true }): Promise<WriteResult<GwolvesDeviceState>> {
    return this.setValue({ setting: 'dpi' }, { kind: 'dpi', value }, consent);
  }
  setDpiStage(
    stage: number,
    value: GWolvesDpiValue,
    consent: { confirm: true }
  ): Promise<WriteResult<GwolvesDeviceState>> {
    if (!Number.isInteger(stage))
      return Promise.reject(
        this.fail('unavailable', 'G-Wolves DPI stage is not enabled.', {
          keepSession: true,
          setting: 'dpiStage'
        })
      );
    return this.setValue({ setting: 'dpiStage', item: stage }, { kind: 'dpi', value, stage }, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<GwolvesDeviceState>> {
    return this.setValue({ setting: 'pollingRate' }, { kind: 'polling', value }, consent);
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<GwolvesDeviceState>> {
    return this.setValue(
      { setting: 'activeDpiStage', item: stage },
      { kind: 'active-stage', stage },
      consent
    );
  }
}
export function createGwolvesSession(device: HidDevice, options: GwolvesSessionOptions = {}): GwolvesSession {
  const match = matchGwolvesAdapter(device);
  const output = requireTransport(device, ['output', 'input']);
  if (!match || !output)
    throw new DeviceError(
      'unsupported',
      'No reviewed G-Wolves configuration adapter matches this HID device.'
    );
  return new Session(output, match, options);
}
