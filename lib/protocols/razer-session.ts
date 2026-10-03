import type { WriteResult } from './write-result';
import type { DeviceDpiTable, DeviceSettingGroup } from './settings-types';
import type { DeviceRuntimeState } from './runtime';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import { getRazerCandidate, type RazerCandidate } from './razer-candidates';
import {
  encodeRazerCurrentDpiRead,
  encodeRazerCurrentDpiWrite,
  decodeRazerCurrentDpiReply
} from './razer-current-dpi';
import { getRazerFeatureAccess, getRazerAccessErrorMessage, isRazerMacAccessError } from './razer-access';
import type { HidDevice } from '../hid';
import {
  RazerUnsupportedRead,
  readRazerCharging,
  readRazerDpiStages,
  readRazerPolling,
  decodeRazerMouseFirmware,
  decodeRazerStandardFirmware,
  razerRotationFirmwareSupported,
  decodeRazerRotation,
  decodeRazerSleepTimeout,
  decodeRazerCriticalLevel,
  decodeRazerReceiverIndicators,
  decodeRazerOverallBrightness,
  isRazerWrite,
  decodeRazerProximityState,
  decodeRazerProximityLift,
  decodeRazerProximityConfiguration,
  decodeRazerBattery,
  decodeRazerDpiStages,
  decodeRazerReply,
  encodeRazerRead,
  encodeRazerWrite,
  type RazerDpiStage,
  type RazerQuery,
  type RazerRead
} from './razer-codec';

export interface RazerAdapterMatch {
  adapterId: RazerCandidate['adapterId'];
  model: string;
  vendorId: number;
  productId: number;
  candidate: RazerCandidate;
  connection: 'wired' | 'receiver';
  writeMode: 'experimental-device';
  hardwareVerified: false;
  evidence: string[];
}
interface SmartTrackingState {
  state?: number;
  liftMode?: number;
  liftHeight?: number;
  configuration?: number[];
}
interface V4Settings {
  sleepSeconds?: number;
  criticalLevel?: number;
  indicators?: number[];
  mouseFirmware?: number[];
  rotation?: { state: number; rawAngle: number };
}
interface RazerConfiguration {
  stages: RazerDpiStage[];
  activeStage: number;
  rate?: number;
  smartTracking?: SmartTrackingState;
  v4Settings?: V4Settings;
}
/** dpi and the stage entries are absent when a field was read but not decoded. */
interface FamilyConfiguration {
  overallBrightness?: number;
  rawSmartReel?: number;
  dpi?: { x: number; y: number; payload: number[] };
  rate?: number;
  table?: { stages: (RazerDpiStage | null)[]; activeStage: number };
}
/** Writes re-emit a whole record, so they may only start from a fully decoded read. */
function requireDecodedConfiguration(state: FamilyConfiguration): asserts state is FamilyConfiguration & {
  dpi: { x: number; y: number; payload: number[] };
  table?: { stages: RazerDpiStage[]; activeStage: number };
} {
  if (!state.dpi || state.table?.stages.some(stage => !stage)) {
    throw new DeviceError(
      'read-only',
      'Razer writes need a fully decoded read: a stored field was not decoded, so the record cannot be preserved.'
    );
  }
}
const familyKey = (state: FamilyConfiguration): string =>
  JSON.stringify({
    x: state.dpi?.x,
    y: state.dpi?.y,
    rate: state.rate,
    table: state.table,
    overallBrightness: state.overallBrightness,
    rawSmartReel: state.rawSmartReel
  });
const smartHeightEditable = (
  state: SmartTrackingState | undefined
): state is SmartTrackingState & { liftHeight: number } =>
  !!state &&
  state.state === 1 &&
  state.liftMode === 1 &&
  state.liftHeight !== undefined &&
  state.liftHeight >= 0 &&
  state.liftHeight <= 2 &&
  Array.isArray(state.configuration);
const sleepEditable = (seconds: number | undefined): seconds is number =>
  seconds !== undefined && seconds >= 60 && seconds <= 900 && seconds % 60 === 0;
const thresholdPercent = (raw: number): number => Math.floor((raw / 255) * 100);
const thresholdEditable = (
  state: V4Settings | undefined,
  rate: number | undefined
): state is V4Settings & { criticalLevel: number } =>
  !!state &&
  rate !== undefined &&
  rate <= 1000 &&
  state.criticalLevel !== undefined &&
  thresholdPercent(state.criticalLevel) >= 5 &&
  thresholdPercent(state.criticalLevel) % 5 === 0;
const indicatorsEditable = (state: V4Settings | undefined): boolean =>
  !!state?.indicators &&
  state.indicators.length === 3 &&
  state.indicators.every(value => value >= 0 && value <= 4);
const rotationDegrees = (raw: number): number => (raw >= 212 ? raw - 256 : raw);
const rotationEditable = (power: V4Settings | undefined): boolean =>
  razerRotationFirmwareSupported(power?.mouseFirmware) &&
  !!power?.rotation &&
  [0, 1].includes(power.rotation.state) &&
  Math.abs(rotationDegrees(power.rotation.rawAngle)) <= 44;
export interface RazerDeviceState {
  adapterId: RazerCandidate['adapterId'];
  model: string;
  protocolVersion: 'Razer 90-byte Feature';
  connection: 'wired' | 'receiver';
  hardwareVerified: false;
  identityVerified: false;
  /** Read-only whenever a stored field was read but not decoded. */
  writeMode: 'experimental-device' | 'read-only';
  evidenceLevel: 'source-reviewed-synthetic-tested';
  dpi?: { axes: 'xy'; current: number; min: number; max: number; step: number; editableStages?: number[] };
  activeDpiStage?: { current: number; options: number[] };
  dpiTable?: DeviceDpiTable;
  sleepTimeout?: { current: number; min: number; max: number; step: number };
  pollingRate?: { current: number; options: number[] };
  settingGroups?: DeviceSettingGroup[];
  featureIssues?: DeviceRuntimeState['featureIssues'];
  /** A null stage, or an absent dpiX/dpiY, was read but not decoded. */
  telemetry: {
    firmware?: string;
    smartTracking?: SmartTrackingState;
    v4Settings?: V4Settings;
    sleepTimeoutSeconds?: number;
    dpiX?: number;
    dpiY?: number;
    dpiStages?: RazerDpiStage[];
    activeStage?: number;
    pollingRateHz?: number;
    batteryPercent?: number;
    charging?: boolean;
    chargingStatus?: number;
    chargingStatusName?: string;
  };
}
export interface RazerSessionOptions {
  hidApi?: HidHost;
  timeoutMs?: number;
}
export interface RazerSession extends EventTarget {
  connect(): Promise<RazerDeviceState>;
  read(): Promise<RazerDeviceState>;
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>>;
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>>;
  setDpiTable(
    stages: { x: number; y: number }[],
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>>;
  setSleepTimeout(minutes: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>>;
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>>;
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>>;
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>>;
  cancel(): void;
  disconnect(): Promise<void>;
}
const configurationKey = (state: RazerDeviceState): string =>
  JSON.stringify({
    activeStage: state.telemetry.activeStage,
    stages: state.telemetry.dpiStages,
    rate: state.pollingRate?.current,
    smartTracking: state.telemetry.smartTracking,
    v4Settings: state.telemetry.v4Settings
  });
/** What a DPI table edit changes: the active stage, one stored stage, or the current DPI. */
function tableEditTarget(stage: number | undefined, value: number | undefined): WriteTarget {
  if (value === undefined) return { setting: 'activeDpiStage', item: stage };
  if (stage === undefined) return { setting: 'dpi' };
  return { setting: 'dpiStage', item: stage };
}
export function matchRazerAdapter(device: HidDevice): RazerAdapterMatch | null {
  const candidate = device && getRazerCandidate(device.vendorId, device.productId);
  if (!candidate || !getRazerFeatureAccess(device)) return null;
  return {
    adapterId: candidate.adapterId,
    model: candidate.model,
    vendorId: device.vendorId,
    productId: device.productId,
    candidate,
    connection: candidate.connection,
    writeMode: 'experimental-device',
    hardwareVerified: false,
    evidence: [...candidate.evidence]
  };
}

class Session extends HidSession<RazerDeviceState, FamilyConfiguration> implements RazerSession {
  private familyTableAvailable: boolean | undefined;
  private readonly optionalIssues = new Map<
    RazerRead | 'dpi' | 'dpi-stages',
    NonNullable<DeviceRuntimeState['featureIssues']>[number]
  >();
  private transaction = 0;

  constructor(
    device: HidTransport,
    private readonly match: RazerAdapterMatch,
    options: RazerSessionOptions
  ) {
    super(device, options, { label: 'Razer', timeoutMs: options.timeoutMs ?? 1800 });
  }

  protected identityHolds(): boolean {
    return matchRazerAdapter(this.device)?.productId === this.match.productId;
  }

  /** The vendor's delay between a report and its reply. */
  private delay(): Promise<void> {
    return this.sleep(this.match.candidate.delayMs);
  }

  private transactionFor(operation: RazerQuery['operation']): number {
    const candidate = this.match.candidate;
    if (
      [
        'standard-firmware',
        'overall-brightness',
        'set-overall-brightness',
        'scroll-smart-reel',
        'set-scroll-smart-reel'
      ].includes(operation)
    )
      return 0x1f;
    const transaction =
      operation === 'dpi-stages' || operation === 'set-dpi-stages'
        ? candidate.dpiTransaction
        : operation === 'polling-rate' || operation === 'set-polling-rate'
          ? candidate.pollingTransaction
          : operation === 'battery'
            ? candidate.batteryTransaction
            : candidate.chargingTransaction;
    return transaction ?? this.transaction++ % 32;
  }

  private async query(operation: RazerRead): Promise<Uint8Array> {
    return this.exchange({ operation, transaction: this.transactionFor(operation) });
  }

  private async optionalRead<T>(
    operation: RazerRead,
    decode: (payload: Uint8Array) => T,
    feature: 'sensor' | 'power' | 'polling-rate' | 'lighting' | 'buttons' = 'power'
  ): Promise<T | undefined> {
    try {
      const value = decode(await this.query(operation));
      this.optionalIssues.delete(operation);
      return value;
    } catch (error) {
      if (!(error instanceof RazerUnsupportedRead)) throw error;
      this.optionalIssues.set(operation, {
        feature,
        kind: 'read',
        message: `Razer ${operation}: not supported by this device.`
      });
      return undefined;
    }
  }

  private async readPolling(): Promise<number | undefined> {
    // The issue is recorded after optionalRead returns: on a successful decode it clears
    // its own entry for this operation, which would drop an issue set inside the closure.
    const reading = await this.optionalRead(
      'polling-rate',
      payload => readRazerPolling(payload, this.match.candidate.profile),
      'polling-rate'
    );
    if (reading && reading.rate === null) {
      // The vendor's own GET substitutes 100 Hz or 8000 Hz here. That substitution is
      // not copied: a frequency the device never reported is not a reading.
      this.optionalIssues.set('polling-rate', {
        feature: 'polling-rate',
        kind: 'limitation',
        label: { zh: '回报率暂不可读', en: 'Polling rate unreadable' },
        message: `Razer polling: ${reading.issue}`
      });
    }
    return reading?.rate ?? undefined;
  }

  private async currentDpiExchange(frame: Uint8Array<ArrayBuffer>) {
    await this.io(() => this.device.sendFeatureReport!(0, frame));
    await this.delay();
    return this.pollFeature({
      reportId: 0,
      attempts: 8,
      accept: view => {
        const reply = decodeRazerCurrentDpiReply(view, frame, this.match.candidate.profile.dpiMax);
        return reply.status === 'ready' ? reply : undefined;
      },
      wait: () => this.delay(),
      exhausted: () => this.fail('device-not-ready', 'The Razer receiver stayed busy. Reconnect and retry.')
    });
  }

  private async readCurrentDpi(): Promise<FamilyConfiguration['dpi']> {
    const storage = [0x008a, 0x00a3].includes(this.match.productId) ? 0 : 1;
    const reply = await this.currentDpiExchange(
      encodeRazerCurrentDpiRead(this.match.candidate.dpiTransaction!, storage)
    );
    if (reply.issues?.length) {
      // A well-formed reply whose value this build cannot interpret is recorded, not
      // discarded: the rest of the configuration is still readable.
      this.optionalIssues.set('dpi', {
        feature: 'dpi',
        kind: 'limitation',
        label: { zh: '当前 DPI 暂不可读', en: 'Current DPI unreadable' },
        message: `Razer current DPI: ${reply.issues.join('; ')}`
      });
      return undefined;
    }
    if (reply.x === undefined || reply.y === undefined)
      throw this.fail('protocol', 'The Razer device did not return its current DPI.');
    this.optionalIssues.delete('dpi');
    return { x: reply.x, y: reply.y, payload: [...reply.payload] };
  }

  private async readFamilyTable(): Promise<FamilyConfiguration['table']> {
    if (this.familyTableAvailable === false) return undefined;
    let bytes: Uint8Array;
    try {
      bytes = await this.query('dpi-stages');
    } catch (error) {
      if (!(error instanceof RazerUnsupportedRead) || this.failure || this.familyTableAvailable === true)
        throw error;
      // Only a correlated unsupported response disables this optional table.
      this.familyTableAvailable = false;
      return undefined;
    }
    try {
      const reading = readRazerDpiStages(bytes, this.match.candidate.profile);
      this.familyTableAvailable = true;
      if (reading.issues.length)
        this.optionalIssues.set('dpi-stages', {
          feature: 'dpi',
          kind: 'limitation',
          label: { zh: '部分 DPI 档位暂不可读', en: 'Some DPI stages unreadable' },
          message: `Razer DPI table: ${reading.issues.join('; ')}`
        });
      else this.optionalIssues.delete('dpi-stages');
      return { stages: reading.stages, activeStage: reading.activeStage };
    } catch (error) {
      // A valid response with no interpretable table does not invalidate the
      // separate current-DPI register. Once a table was read, losing it is an error.
      if (this.familyTableAvailable === true) throw error;
      this.familyTableAvailable = false;
      return undefined;
    }
  }

  private async readSmartReel(): Promise<number | undefined> {
    const raw = await this.optionalRead('scroll-smart-reel', payload => payload[1], 'buttons');
    if (raw !== undefined && raw > 1)
      this.optionalIssues.set('scroll-smart-reel', {
        feature: 'buttons',
        kind: 'limitation',
        label: { zh: '智能滚轮状态暂不可读', en: 'Smart Reel preference unreadable' },
        message: `Razer Smart Reel: unsupported raw preference ${raw}.`
      });
    return raw;
  }
  private async readFamilyConfiguration(): Promise<FamilyConfiguration> {
    this.requireOpen();
    const dpi = await this.readCurrentDpi();
    const rate = await this.readPolling();
    const table = await this.readFamilyTable();
    const overallBrightness = this.match.candidate.overallBrightness
      ? await this.optionalRead('overall-brightness', decodeRazerOverallBrightness, 'lighting')
      : undefined;
    const rawSmartReel = this.match.candidate.scrollSmartReel ? await this.readSmartReel() : undefined;
    const after = await this.readCurrentDpi();
    const rateAfter = await this.readPolling();
    const tableAfter = table ? await this.readFamilyTable() : undefined;
    const brightnessAfter = this.match.candidate.overallBrightness
      ? await this.optionalRead('overall-brightness', decodeRazerOverallBrightness, 'lighting')
      : undefined;
    const smartReelAfter = this.match.candidate.scrollSmartReel ? await this.readSmartReel() : undefined;
    // Compared through the key so an unread DPI on both passes is stable rather than
    // an error, while a value that actually moved is still caught.
    if (
      dpi?.x !== after?.x ||
      dpi?.y !== after?.y ||
      rate !== rateAfter ||
      overallBrightness !== brightnessAfter ||
      rawSmartReel !== smartReelAfter ||
      JSON.stringify(table) !== JSON.stringify(tableAfter)
    )
      throw this.fail('changed-during-read', 'Razer settings changed during the read. Read settings again.');
    return {
      ...(after ? { dpi: after } : {}),
      rate,
      ...(tableAfter ? { table: tableAfter } : {}),
      overallBrightness: brightnessAfter,
      rawSmartReel: smartReelAfter
    };
  }

  private async readFamilyState(
    expected?: FamilyConfiguration,
    alternateTable?: FamilyConfiguration['table']
  ): Promise<RazerDeviceState> {
    this.optionalIssues.clear();
    const candidate = this.match.candidate;
    const batteryPercent = candidate.battery
      ? await this.optionalRead('battery', decodeRazerBattery)
      : undefined;
    const chargingReading = candidate.charging
      ? await this.optionalRead('charging', readRazerCharging)
      : undefined;
    if (chargingReading?.issues.length)
      this.optionalIssues.set('charging', {
        feature: 'power',
        kind: 'limitation',
        label: { zh: '充电状态暂不可读', en: 'Charging state unreadable' },
        message: `Razer charging: ${chargingReading.issues.join('; ')}`
      });
    else if (chargingReading) this.optionalIssues.delete('charging');
    const charging = chargingReading?.charging ?? undefined;
    const current = await this.readFamilyConfiguration();
    if (
      expected &&
      familyKey(current) !== familyKey(expected) &&
      (!alternateTable || familyKey(current) !== familyKey({ ...expected, table: alternateTable }))
    )
      throw this.fail('readback-mismatch', 'Razer setting readback mismatch.');
    const firmware = candidate.firmware
      ? await this.optionalRead('standard-firmware', decodeRazerStandardFirmware, 'sensor')
      : undefined;
    const table = current.table;
    const settingGroups: NonNullable<RazerDeviceState['settingGroups']> = [];
    if (current.overallBrightness !== undefined)
      settingGroups.push({
        id: 'overallBrightness',
        label: { zh: '整体亮度', en: 'Overall brightness' },
        section: 'lighting',
        description: { zh: '0 为最低，255 为最高。', en: '0 is the minimum; 255 is the maximum.' },
        fields: [
          {
            key: 'level',
            label: { zh: '亮度（0–255）', en: 'Brightness (0–255)' },
            kind: 'number',
            current: current.overallBrightness,
            min: 0,
            max: 255,
            step: 1
          }
        ]
      });
    if (current.rawSmartReel === 0 || current.rawSmartReel === 1)
      settingGroups.push({
        id: 'scrollSmartReel',
        label: { zh: '智能滚轮', en: 'Smart Reel' },
        section: 'performance',
        description: {
          zh: '自动切换有段落感和自由滚动模式。',
          en: 'Automatically switch between tactile and free-spin scrolling.'
        },
        fields: [
          {
            key: 'enabled',
            label: { zh: '启用', en: 'Enabled' },
            kind: 'boolean',
            current: current.rawSmartReel,
            options: [0, 1]
          }
        ]
      });
    const state: RazerDeviceState = {
      adapterId: this.match.adapterId,
      model: this.match.model,
      protocolVersion: 'Razer 90-byte Feature',
      connection: this.match.connection,
      hardwareVerified: false,
      identityVerified: false,
      // Any undecoded family field keeps all settings read-only.
      writeMode:
        this.optionalIssues.size &&
        [...this.optionalIssues.values()].some(issue => issue.kind === 'limitation')
          ? 'read-only'
          : 'experimental-device',
      evidenceLevel: 'source-reviewed-synthetic-tested',
      ...(current.dpi
        ? {
            dpi: {
              axes: 'xy',
              current: current.dpi.x,
              min: 100,
              max: candidate.profile.dpiMax,
              step: 1,
              ...(table && table.stages.every(stage => stage)
                ? { editableStages: table.stages.map((_, i) => i + 1) }
                : {})
            }
          }
        : {}),
      ...(table && table.stages.every(stage => stage)
        ? { activeDpiStage: { current: table.activeStage, options: table.stages.map((_, i) => i + 1) } }
        : {}),
      ...(current.rate === undefined
        ? {}
        : { pollingRate: { current: current.rate, options: [...candidate.profile.pollingRates] } }),
      ...(settingGroups.length ? { settingGroups } : {}),
      ...(this.optionalIssues.size ? { featureIssues: [...this.optionalIssues.values()] } : {}),
      telemetry: {
        ...(firmware === undefined ? {} : { firmware }),
        ...(current.dpi ? { dpiX: current.dpi.x, dpiY: current.dpi.y } : {}),
        ...(current.rate === undefined ? {} : { pollingRateHz: current.rate }),
        ...(chargingReading && chargingReading.status !== undefined
          ? {
              chargingStatus: chargingReading.status,
              ...(chargingReading.statusName ? { chargingStatusName: chargingReading.statusName } : {})
            }
          : {}),
        // Withheld whole rather than shortened: a partial list would read as if a later
        // stage's value belonged to an earlier stage number.
        ...(table && table.stages.every(stage => stage)
          ? { dpiStages: table.stages as RazerDpiStage[], activeStage: table.activeStage }
          : {}),
        ...(batteryPercent === undefined ? {} : { batteryPercent }),
        ...(charging === undefined ? {} : { charging })
      }
    };
    return this.showState(state, current);
  }

  /**
   * Pro review PR21-READONLY-WRITE-GATE. read-only was published as a state flag but no
   * public write path enforced it: requireDecodedConfiguration only covers the current
   * DPI and the stage table, so an unreadable polling code or charging state left every
   * SET reachable on a device this build had already declared read-only.
   *
   * keepSession on purpose. The queue ends the session for every other error, which
   * closes the device; a field this build cannot read is a reason to refuse the write,
   * not to drop the connection.
   *
   * writeSetting() and sending() refuse a write while the shown state is read-only.
   * This check reads the issues of the latest read instead, which also covers the
   * preflight's own reads before anything is sent.
   */
  private requireWritableRead(): void {
    if ([...this.optionalIssues.values()].some(issue => issue.kind === 'limitation')) {
      throw this.fail(
        'read-only',
        'Razer settings are read-only because a field could not be decoded. Read settings again before applying.',
        { keepSession: true }
      );
    }
  }

  /** A write needs the displayed read it started from; one queued before the first read has none. */
  private notConnected(): DeviceError {
    return this.fail('not-connected', 'Connect the Razer device first.');
  }

  private async familyPreflight(displayed: string | undefined): Promise<FamilyConfiguration> {
    this.requireOpen();
    if (!this.shown || !displayed) throw this.notConnected();
    this.requireWritableRead();
    const stale = () =>
      this.fail(
        'stale',
        'Razer settings changed since they were displayed. Read settings again before applying.',
        { keepSession: true, refresh: true }
      );
    if (this.refreshRequired || familyKey(this.shown) !== displayed) throw stale();
    const current = await this.readFamilyConfiguration();
    // Re-checked after the fresh read: a field can become unreadable between the two.
    this.requireWritableRead();
    if (familyKey(current) !== displayed) throw stale();
    return current;
  }

  private editFamilyDpi(value: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>> {
    return this.writeSetting({ setting: 'dpi' }, consent, () => {
      if (!Number.isInteger(value) || value < 100 || value > this.match.candidate.profile.dpiMax)
        throw this.fail('invalid-value', 'Invalid Razer DPI.', { setting: 'dpi' });
      const displayed = this.shown ? familyKey(this.shown) : undefined;
      return async () => {
        const current = await this.familyPreflight(displayed);
        requireDecodedConfiguration(current);
        await this.sending(() =>
          this.currentDpiExchange(
            encodeRazerCurrentDpiWrite(this.match.candidate.dpiTransaction!, { x: value, y: value }, 1)
          )
        );
        const table = current.table ? structuredClone(current.table) : undefined;
        if (table)
          table.stages[table.activeStage - 1] = {
            ...table.stages[table.activeStage - 1],
            x: value,
            y: value
          };
        // Firmware may update its active stored row or keep presets independent.
        // Both preserve every other stored stage and require an actual current-DPI GET.
        return this.verifying(() =>
          this.readFamilyState(
            { ...current, dpi: { ...current.dpi, x: value, y: value }, ...(table ? { table } : {}) },
            current.table
          )
        );
      };
    });
  }

  private editFamilyTable(
    stage: number | undefined,
    value: number | undefined,
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>> {
    return this.writeSetting(tableEditTarget(stage, value), consent, () => {
      const table = this.shown?.table;
      if (
        !table ||
        (stage !== undefined && (!Number.isInteger(stage) || stage < 1 || stage > table.stages.length))
      )
        throw this.fail('invalid-value', 'Razer DPI stage must exist in the displayed table.', {
          setting: 'dpiStage'
        });
      if (
        value !== undefined &&
        (!Number.isInteger(value) || value < 100 || value > this.match.candidate.profile.dpiMax)
      )
        throw this.fail('invalid-value', 'Invalid Razer DPI.', { setting: 'dpiStage' });
      const displayed = familyKey(this.shown!);
      return async () => {
        const current = await this.familyPreflight(displayed);
        requireDecodedConfiguration(current);
        if (!current.table)
          throw this.fail('unavailable', 'Razer DPI stages are unavailable.', { setting: 'dpiStage' });
        const next = structuredClone(current.table);
        if (value === undefined) next.activeStage = stage!;
        else {
          const index = (stage ?? next.activeStage) - 1;
          next.stages[index] = { ...next.stages[index], x: value, y: value };
        }
        await this.write({
          operation: 'set-dpi-stages',
          transaction: this.transactionFor('set-dpi-stages'),
          ...next
        });
        const active = next.stages[next.activeStage - 1];
        return this.verifying(() =>
          this.readFamilyState({ ...current, table: next, dpi: { ...current.dpi, x: active.x, y: active.y } })
        );
      };
    });
  }

  private async exchange(query: RazerQuery): Promise<Uint8Array> {
    const bytes = isRazerWrite(query)
      ? encodeRazerWrite(query, this.match.candidate.profile)
      : encodeRazerRead(query, this.match.candidate.profile);
    await this.io(() => this.device.sendFeatureReport!(0, bytes));
    await this.delay();
    return this.pollFeature({
      reportId: 0,
      attempts: 8,
      accept: view => {
        const reply = decodeRazerReply(view, query, this.match.candidate.profile);
        return reply.status === 'ready' ? reply.payload : undefined;
      },
      wait: () => this.delay(),
      exhausted: () => this.fail('device-not-ready', 'The Razer receiver stayed busy. Reconnect and retry.')
    });
  }

  /** Sends one SET and waits for the device to acknowledge it. */
  private write(query: RazerQuery): Promise<Uint8Array> {
    return this.sending(() => this.exchange(query));
  }

  connect(): Promise<RazerDeviceState> {
    return this.enqueue(async () => {
      if (this.state) return this.readState();
      await this.open(() =>
        this.device.open().catch(error => {
          throw this.openFailure(error);
        })
      );
      return this.readState();
    });
  }

  /**
   * A refused open keeps the browser's message, plus the macOS permission steps
   * when they apply. That case is 'access-denied', so the headline shows those
   * steps; any other open failure stays a transport error.
   */
  private openFailure(error: unknown): DeviceError {
    const message = getRazerAccessErrorMessage(error);
    if (isRazerMacAccessError(error)) return this.fail('access-denied', message, { cause: error });
    return this.fail('transport', message, { cause: error });
  }

  private async readState(expected?: RazerConfiguration): Promise<RazerDeviceState> {
    this.requireOpen();
    this.optionalIssues.clear();
    if (this.match.candidate.profile.format === 'openrazer') return this.readFamilyState();
    const dpiBytes = await this.query('dpi-stages');
    // Pro review PR21-V4-READERS-NOT-MIGRATED: the tolerant readers were wired into the
    // openrazer family path only, so on captured-v4 an unreadable stage value or a
    // charging status above 1 still closed the device. Same readers, same rules, here.
    const reading = readRazerDpiStages(dpiBytes, this.match.candidate.profile);
    const { stages, activeStage } = reading;
    if (reading.issues.length)
      this.optionalIssues.set('dpi-stages', {
        feature: 'dpi',
        kind: 'limitation',
        label: { zh: '部分 DPI 档位暂不可读', en: 'Some DPI stages unreadable' },
        message: `Razer DPI table: ${reading.issues.join('; ')}`
      });
    const pollingRateHz = await this.readPolling();
    const batteryPercent = this.match.candidate.battery
      ? await this.optionalRead('battery', decodeRazerBattery)
      : undefined;
    const chargingReading = this.match.candidate.charging
      ? await this.optionalRead('charging', readRazerCharging)
      : undefined;
    if (chargingReading?.issues.length)
      this.optionalIssues.set('charging', {
        feature: 'power',
        kind: 'limitation',
        label: { zh: '充电状态暂不可读', en: 'Charging state unreadable' },
        message: `Razer charging: ${chargingReading.issues.join('; ')}`
      });
    const charging = chargingReading?.charging ?? undefined;
    const smartTracking = await this.readSmartTracking();
    const smartAfter = await this.readSmartTracking();
    if (JSON.stringify(smartTracking) !== JSON.stringify(smartAfter))
      throw this.fail(
        'changed-during-read',
        'Razer smart tracking changed during the read. Reconnect to refresh.'
      );
    const v4Settings = await this.readV4Settings();
    if (JSON.stringify(v4Settings) !== JSON.stringify(await this.readV4Settings()))
      throw this.fail(
        'changed-during-read',
        'Razer power or indicator settings changed during the read. Reconnect to refresh.'
      );
    const dpiAfter = await this.query('dpi-stages');
    if (dpiBytes.some((byte, index) => byte !== dpiAfter[index]))
      throw this.fail(
        'changed-during-read',
        'Razer DPI settings changed during the read. Reconnect to refresh.'
      );
    if (pollingRateHz !== (await this.readPolling()))
      throw this.fail(
        'changed-during-read',
        'Razer polling rate changed during the read. Reconnect to refresh.'
      );
    this.check();
    if (
      expected &&
      (JSON.stringify(v4Settings) !== JSON.stringify(expected.v4Settings) ||
        JSON.stringify(smartTracking) !== JSON.stringify(expected.smartTracking) ||
        pollingRateHz !== expected.rate ||
        activeStage !== expected.activeStage ||
        JSON.stringify(stages) !== JSON.stringify(expected.stages))
    )
      throw this.fail('readback-mismatch', 'Razer setting readback mismatch.');
    const settingGroups = this.settingGroups(smartTracking, v4Settings, pollingRateHz);
    const active = stages[activeStage - 1];
    // Withheld whole, never shortened: a list missing stage 3 reads as if stage 4's
    // value belonged to stage 3, and the stage numbers key every write address.
    const readableStages = stages.every(stage => stage) ? (stages as RazerDpiStage[]) : undefined;
    const state: RazerDeviceState = {
      adapterId: this.match.adapterId,
      model: this.match.model,
      protocolVersion: 'Razer 90-byte Feature',
      connection: this.match.connection,
      hardwareVerified: false,
      identityVerified: false,
      writeMode: [...this.optionalIssues.values()].some(issue => issue.kind === 'limitation')
        ? 'read-only'
        : 'experimental-device',
      evidenceLevel: 'source-reviewed-synthetic-tested',
      ...(active
        ? {
            dpi: {
              axes: 'xy' as const,
              current: active.x,
              min: 100,
              max: this.match.candidate.profile.dpiMax,
              step: 1,
              ...(readableStages ? { editableStages: readableStages.map((_, index) => index + 1) } : {})
            }
          }
        : {}),
      ...(readableStages
        ? { activeDpiStage: { current: activeStage, options: readableStages.map((_, index) => index + 1) } }
        : {}),
      ...(pollingRateHz === undefined
        ? {}
        : {
            pollingRate: { current: pollingRateHz, options: [...this.match.candidate.profile.pollingRates] }
          }),
      ...(this.optionalIssues.size ? { featureIssues: [...this.optionalIssues.values()] } : {}),
      ...(settingGroups.length ? { settingGroups } : {}),
      ...(this.smartTrackingEndpoint() && readableStages?.every(stage => stage.x >= 100 && stage.y >= 100)
        ? {
            dpiTable: {
              min: 100,
              max: 50000,
              step: 1,
              minStages: 1,
              maxStages: 5,
              axes: 'independent' as const
            }
          }
        : {}),
      ...(sleepEditable(v4Settings?.sleepSeconds)
        ? { sleepTimeout: { current: v4Settings.sleepSeconds / 60, min: 1, max: 15, step: 1 } }
        : {}),
      telemetry: {
        ...(smartTracking ? { smartTracking } : {}),
        ...(v4Settings ? { v4Settings } : {}),
        ...(v4Settings?.sleepSeconds === undefined ? {} : { sleepTimeoutSeconds: v4Settings.sleepSeconds }),
        ...(active ? { dpiX: active.x, dpiY: active.y } : {}),
        ...(readableStages ? { dpiStages: readableStages, activeStage } : {}),
        ...(chargingReading
          ? {
              chargingStatus: chargingReading.status,
              ...(chargingReading.statusName ? { chargingStatusName: chargingReading.statusName } : {})
            }
          : {}),
        ...(pollingRateHz === undefined ? {} : { pollingRateHz }),
        ...(batteryPercent === undefined ? {} : { batteryPercent }),
        ...(charging === undefined ? {} : { charging })
      }
    };
    return this.showState(state);
  }

  private smartTrackingEndpoint(): boolean {
    return (
      this.match.adapterId === 'razer-viper-v4-config' &&
      this.match.candidate.profile.format === 'captured-v4' &&
      [0xe5, 0xe6].includes(this.match.productId)
    );
  }
  private async readSmartTracking(): Promise<SmartTrackingState | undefined> {
    if (!this.smartTrackingEndpoint()) return undefined;
    const state = await this.optionalRead('proximity-state', decodeRazerProximityState, 'sensor');
    const lift = await this.optionalRead('proximity-lift', decodeRazerProximityLift, 'sensor');
    const configuration = await this.optionalRead(
      'proximity-configuration',
      decodeRazerProximityConfiguration,
      'sensor'
    );
    return { state, ...lift, configuration };
  }
  private async readV4Settings(): Promise<V4Settings | undefined> {
    if (!this.smartTrackingEndpoint()) return undefined;
    const readFirmware = () => this.optionalRead('mouse-firmware', decodeRazerMouseFirmware, 'sensor');
    const mouseFirmware = await readFirmware();
    let rotation: V4Settings['rotation'];
    if (razerRotationFirmwareSupported(mouseFirmware)) {
      rotation = await this.optionalRead('rotation', decodeRazerRotation, 'sensor');
    }
    const sleepSeconds = await this.optionalRead('sleep-timeout', decodeRazerSleepTimeout);
    const criticalLevel = await this.optionalRead('critical-level', decodeRazerCriticalLevel);
    const indicators =
      this.match.connection === 'receiver'
        ? await this.optionalRead('receiver-indicators', decodeRazerReceiverIndicators)
        : undefined;
    if (JSON.stringify(mouseFirmware) !== JSON.stringify(await readFirmware()))
      throw this.fail(
        'changed-during-read',
        'Razer mouse firmware changed during the read. Reconnect to refresh.'
      );
    return {
      sleepSeconds,
      criticalLevel,
      ...(indicators ? { indicators } : {}),
      ...(mouseFirmware ? { mouseFirmware } : {}),
      ...(rotation ? { rotation } : {})
    };
  }
  private settingGroups(
    smartTracking: SmartTrackingState | undefined,
    power: V4Settings | undefined,
    rate: number | undefined
  ): DeviceSettingGroup[] {
    const groups: DeviceSettingGroup[] = [];
    if (smartHeightEditable(smartTracking))
      groups.push({
        id: 'smartTracking',
        label: { zh: '智能追踪', en: 'Smart tracking' },
        section: 'performance',
        fields: [
          {
            key: 'height',
            label: { zh: '追踪距离', en: 'Tracking distance' },
            kind: 'number',
            current: smartTracking.liftHeight + 1,
            options: [1, 2, 3],
            optionLabels: {
              1: { zh: '低', en: 'Low' },
              2: { zh: '中', en: 'Medium' },
              3: { zh: '高', en: 'High' }
            }
          }
        ]
      });
    if (thresholdEditable(power, rate))
      groups.push({
        id: 'lowPowerThreshold',
        label: { zh: '低电量模式', en: 'Low power mode' },
        section: 'power',
        description: {
          zh: '回报率不高于 1000 Hz 时可调整。',
          en: 'Available at polling rates up to 1000 Hz.'
        },
        fields: [
          {
            key: 'percent',
            label: { zh: '电量阈值 (%)', en: 'Battery threshold (%)' },
            kind: 'number',
            current: thresholdPercent(power.criticalLevel),
            min: 5,
            max: 100,
            step: 5
          }
        ]
      });
    if (indicatorsEditable(power))
      groups.push({
        id: 'receiverIndicators',
        label: { zh: '接收器指示灯', en: 'Receiver indicators' },
        section: 'lighting',
        fields: power!.indicators!.map((current, index) => ({
          key: `led${index + 1}`,
          label: { zh: `指示灯 ${index + 1}`, en: `Indicator ${index + 1}` },
          kind: 'number',
          current,
          options: [0, 1, 2, 3, 4],
          optionLabels: {
            0: { zh: '关闭', en: 'Off' },
            1: { zh: '电量', en: 'Battery level' },
            2: { zh: '连接质量', en: 'Connection quality' },
            3: { zh: '回报率', en: 'Polling rate' },
            4: { zh: 'DPI 档位', en: 'DPI stage' }
          }
        }))
      });
    if (rotationEditable(power))
      groups.push({
        id: 'rotation',
        label: { zh: '传感器旋转', en: 'Sensor rotation' },
        section: 'performance',
        fields: [
          {
            key: 'enabled',
            label: { zh: '启用', en: 'Enabled' },
            kind: 'number',
            current: power!.rotation!.state,
            options: [0, 1],
            optionLabels: { 0: { zh: '关闭', en: 'Off' }, 1: { zh: '开启', en: 'On' } }
          },
          {
            key: 'degrees',
            label: { zh: '旋转角度 (°)', en: 'Rotation angle (°)' },
            kind: 'number',
            current: rotationDegrees(power!.rotation!.rawAngle),
            min: -44,
            max: 44,
            step: 1
          }
        ]
      });
    return groups;
  }

  read(): Promise<RazerDeviceState> {
    return this.enqueue(() => this.readState());
  }
  private async preflight(displayed: string | undefined): Promise<RazerConfiguration> {
    this.requireOpen();
    if (!this.state || !displayed) throw this.notConnected();
    this.requireWritableRead();
    const stale = () =>
      this.fail(
        'stale',
        'Razer settings changed since they were displayed. Read settings again before applying.',
        { keepSession: true, refresh: true }
      );
    if (this.refreshRequired || configurationKey(this.state) !== displayed) throw stale();
    const first = await this.query('dpi-stages');
    const current = decodeRazerDpiStages(first, this.match.candidate.profile);
    const rate = await this.readPolling();
    const smartTracking = await this.readSmartTracking();
    const smartAfter = await this.readSmartTracking();
    const v4Settings = await this.readV4Settings();
    const v4After = await this.readV4Settings();
    const second = await this.query('dpi-stages');
    const rateAfter = await this.readPolling();
    // Re-checked after the fresh reads above, which repopulate optionalIssues.
    this.requireWritableRead();
    // The captured storage selector is fixed at 1 and validated by both decoders;
    // this protocol exposes no independent active-profile field. Battery is excluded.
    if (
      first.some((byte, index) => byte !== second[index]) ||
      rate !== rateAfter ||
      JSON.stringify(smartTracking) !== JSON.stringify(smartAfter) ||
      JSON.stringify(v4Settings) !== JSON.stringify(v4After) ||
      JSON.stringify({
        activeStage: current.activeStage,
        stages: current.stages,
        rate,
        smartTracking,
        v4Settings
      }) !== displayed
    )
      throw stale();
    return { ...current, rate, smartTracking, v4Settings };
  }
  private editDpiTable(
    stage: number | undefined,
    value: number | undefined,
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>> {
    if (this.match.candidate.profile.format === 'openrazer')
      return this.editFamilyTable(stage, value, consent);
    return this.writeSetting(tableEditTarget(stage, value), consent, () => {
      if (
        value !== undefined &&
        (!Number.isInteger(value) || value < 100 || value > this.match.candidate.profile.dpiMax)
      )
        throw this.fail(
          'invalid-value',
          `Razer DPI must be an integer from 100 to ${this.match.candidate.profile.dpiMax}.`,
          { setting: 'dpi' }
        );
      if (
        stage !== undefined &&
        (!Number.isInteger(stage) ||
          stage < 1 ||
          !this.state?.telemetry.dpiStages ||
          stage > this.state.telemetry.dpiStages.length)
      )
        throw this.fail('invalid-value', 'Razer DPI stage must exist in the displayed table.', {
          setting: 'dpiStage'
        });
      const displayed = this.state ? configurationKey(this.state) : undefined;
      return async () => {
        const current = await this.preflight(displayed);
        if (value === undefined) current.activeStage = stage!;
        else {
          const index = (stage ?? current.activeStage) - 1;
          current.stages[index] = { ...current.stages[index], x: value, y: value };
        }
        await this.write({
          operation: 'set-dpi-stages',
          transaction: this.transactionFor('set-dpi-stages'),
          ...current
        });
        return this.verifying(() => this.readState(current));
      };
    });
  }
  setDpi(value: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>> {
    // Do not let an omitted runtime argument accidentally become a stage-switch command.
    if (typeof value !== 'number')
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Razer DPI.', { keepSession: true, setting: 'dpi' })
      );
    if (this.match.candidate.profile.format === 'openrazer') return this.editFamilyDpi(value, consent);
    return this.editDpiTable(undefined, value, consent);
  }
  setDpiStage(
    stage: number,
    value: number,
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>> {
    if (typeof stage !== 'number' || typeof value !== 'number')
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Razer DPI stage edit.', {
          keepSession: true,
          setting: 'dpiStage'
        })
      );
    return this.editDpiTable(stage, value, consent);
  }
  setDpiTable(
    stages: { x: number; y: number }[],
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>> {
    return this.writeSetting({ setting: 'dpiTable' }, consent, () => {
      if (!this.smartTrackingEndpoint() || !this.state?.dpiTable)
        throw this.fail('unavailable', 'Razer independent DPI table editing is unavailable.', {
          setting: 'dpiTable'
        });
      if (
        !Array.isArray(stages) ||
        stages.length < 1 ||
        stages.length > 5 ||
        stages.length < (this.state.telemetry.activeStage ?? 1) ||
        Array.from(stages).some(
          stage =>
            !stage ||
            ![stage.x, stage.y].every(value => Number.isInteger(value) && value >= 100 && value <= 50000)
        )
      )
        throw this.fail('invalid-value', 'Invalid Razer DPI table. Keep the active stage in the table.', {
          setting: 'dpiTable'
        });
      const detached = stages.map(({ x, y }) => ({ x, y }));
      const displayed = configurationKey(this.state);
      return async () => {
        const current = await this.preflight(displayed);
        await this.write({
          operation: 'set-dpi-stages',
          transaction: this.transactionFor('set-dpi-stages'),
          stages: detached,
          activeStage: current.activeStage
        });
        return this.verifying(() => this.readState({ ...current, stages: detached }));
      };
    });
  }
  setSleepTimeout(minutes: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>> {
    return this.writeSetting({ setting: 'sleepTimeout' }, consent, () => {
      if (!this.smartTrackingEndpoint() || !this.state?.sleepTimeout)
        throw this.fail('unavailable', 'Razer sleep timeout is unavailable.', {
          setting: 'sleepTimeout'
        });
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 15)
        throw this.fail('invalid-value', 'Razer sleep timeout must be 1–15 minutes.', {
          setting: 'sleepTimeout'
        });
      const displayed = configurationKey(this.state);
      return async () => {
        const current = await this.preflight(displayed);
        if (!current.v4Settings || !sleepEditable(current.v4Settings.sleepSeconds))
          throw this.fail('stale', 'Razer sleep prerequisites changed.', { setting: 'sleepTimeout' });
        await this.write({
          operation: 'set-sleep-timeout',
          transaction: this.transactionFor('set-sleep-timeout'),
          minutes
        });
        return this.verifying(() =>
          this.readState({ ...current, v4Settings: { ...current.v4Settings, sleepSeconds: minutes * 60 } })
        );
      };
    });
  }
  setActiveDpiStage(stage: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>> {
    if (typeof stage !== 'number')
      return Promise.reject(
        this.fail('invalid-value', 'Invalid Razer DPI stage.', {
          keepSession: true,
          setting: 'activeDpiStage'
        })
      );
    return this.editDpiTable(stage, undefined, consent);
  }
  setPollingRate(value: number, consent: { confirm: true }): Promise<WriteResult<RazerDeviceState>> {
    return this.writeSetting({ setting: 'pollingRate' }, consent, () => {
      if (!this.match.candidate.profile.pollingRates.includes(value))
        throw this.fail('invalid-value', 'Unsupported Razer polling rate.', {
          setting: 'pollingRate'
        });
      if (!this.state?.pollingRate)
        throw this.fail('unavailable', 'Razer polling rate is unavailable.', {
          setting: 'pollingRate'
        });
      if (this.match.candidate.profile.format === 'openrazer') return this.openrazerRateBody(value);
      return this.capturedRateBody(value);
    });
  }
  /** The openrazer polling SET. An extended endpoint takes it twice, once per selector. */
  private openrazerRateBody(value: number): () => Promise<RazerDeviceState> {
    const displayed = this.shown ? familyKey(this.shown) : undefined;
    return async () => {
      const current = await this.familyPreflight(displayed);
      requireDecodedConfiguration(current);
      const candidate = this.match.candidate;
      if (candidate.profile.polling === 'extended') {
        await this.write({
          operation: 'set-polling-rate',
          transaction: this.transactionFor('set-polling-rate'),
          value,
          selector: 0
        });
        await this.write({
          operation: 'set-polling-rate',
          transaction: candidate.pollingWriteTransaction!,
          value,
          selector: 1
        });
      } else
        await this.write({
          operation: 'set-polling-rate',
          transaction: this.transactionFor('set-polling-rate'),
          value
        });
      return this.verifying(() => this.readFamilyState({ ...current, rate: value }));
    };
  }
  /** The captured-v4 polling SET. */
  private capturedRateBody(value: number): () => Promise<RazerDeviceState> {
    const displayed = this.state ? configurationKey(this.state) : undefined;
    return async () => {
      const current = await this.preflight(displayed);
      await this.write({
        operation: 'set-polling-rate',
        transaction: this.transactionFor('set-polling-rate'),
        value
      });
      return this.verifying(() => this.readState({ ...current, rate: value }));
    };
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<WriteResult<RazerDeviceState>> {
    return this.writeSetting({ setting: 'settingGroup', item: id }, consent, () => {
      const group = this.state?.settingGroups?.find(group => group.id === id);
      const familyGroup =
        (id === 'overallBrightness' && this.match.candidate.overallBrightness) ||
        (id === 'scrollSmartReel' && this.match.candidate.scrollSmartReel);
      if (!group || (!familyGroup && !this.smartTrackingEndpoint()))
        throw this.fail(
          'unavailable',
          'Razer setting group or smart height is unavailable for the current device state.',
          { setting: 'settingGroup' }
        );
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== group.fields.length ||
        group.fields.some(
          field =>
            !Object.hasOwn(values, field.key) ||
            !Number.isInteger(values[field.key]) ||
            (field.kind === 'boolean' && ![0, 1].includes(values[field.key])) ||
            (field.options
              ? !field.options.includes(values[field.key])
              : values[field.key] < field.min! ||
                values[field.key] > field.max! ||
                (values[field.key] - field.min!) % field.step! !== 0)
        )
      )
        throw this.fail('invalid-value', 'Invalid Razer setting group or smart height setting.', {
          setting: 'settingGroup'
        });
      const draft = Object.fromEntries(group.fields.map(field => [field.key, values[field.key]]));
      if (familyGroup) {
        const desired = id === 'overallBrightness' ? draft.level : draft.enabled;
        const displayed = this.shown ? familyKey(this.shown) : undefined;
        return async () => {
          const current = await this.familyPreflight(displayed);
          const observed = id === 'overallBrightness' ? current.overallBrightness : current.rawSmartReel;
          if (observed === undefined)
            throw this.fail('stale', 'Razer setting group is unavailable. Read settings again.', {
              keepSession: true,
              refresh: true
            });
          if (observed === desired) return this.readFamilyState(current);
          await this.write(
            id === 'overallBrightness'
              ? {
                  operation: 'set-overall-brightness',
                  transaction: this.transactionFor('set-overall-brightness'),
                  level: desired
                }
              : {
                  operation: 'set-scroll-smart-reel',
                  transaction: this.transactionFor('set-scroll-smart-reel'),
                  enabled: desired
                }
          );
          return this.verifying(() =>
            this.readFamilyState(
              id === 'overallBrightness'
                ? { ...current, overallBrightness: desired }
                : { ...current, rawSmartReel: desired }
            )
          );
        };
      }
      const displayed = this.state ? configurationKey(this.state) : undefined;
      return async () => {
        const current = await this.preflight(displayed);
        if (id === 'rotation') {
          if (!rotationEditable(current.v4Settings))
            throw this.fail('stale', 'Razer rotation prerequisites changed.', { setting: 'settingGroup' });
          await this.write({
            operation: 'set-rotation',
            transaction: this.transactionFor('set-rotation'),
            enabled: draft.enabled,
            degrees: draft.degrees
          });
          return this.verifying(() =>
            this.readState({
              ...current,
              v4Settings: {
                ...current.v4Settings!,
                rotation: { state: draft.enabled, rawAngle: draft.degrees & 255 }
              }
            })
          );
        }
        if (id === 'lowPowerThreshold') {
          if (!thresholdEditable(current.v4Settings, current.rate))
            throw this.fail('stale', 'Razer low power prerequisites changed.', { setting: 'settingGroup' });
          await this.write({
            operation: 'set-critical-level',
            transaction: this.transactionFor('set-critical-level'),
            percent: draft.percent
          });
          return this.verifying(() =>
            this.readState({
              ...current,
              v4Settings: { ...current.v4Settings, criticalLevel: Math.ceil((draft.percent / 100) * 255) }
            })
          );
        }
        if (id === 'receiverIndicators') {
          if (this.match.connection !== 'receiver' || !indicatorsEditable(current.v4Settings))
            throw this.fail('stale', 'Razer receiver indicator prerequisites changed.', {
              setting: 'settingGroup'
            });
          const indicators = [draft.led1, draft.led2, draft.led3];
          await this.write({
            operation: 'set-receiver-indicators',
            transaction: this.transactionFor('set-receiver-indicators'),
            indicators
          });
          return this.verifying(() =>
            this.readState({ ...current, v4Settings: { ...current.v4Settings!, indicators } })
          );
        }
        if (!smartHeightEditable(current.smartTracking))
          throw this.fail('stale', 'Razer smart tracking prerequisites changed.', {
            setting: 'settingGroup'
          });
        const height = draft.height - 1;
        await this.write({
          operation: 'set-smart-height',
          transaction: this.transactionFor('set-smart-height'),
          height
        });
        return this.verifying(() =>
          this.readState({ ...current, smartTracking: { ...current.smartTracking, liftHeight: height } })
        );
      };
    });
  }
}

export function createRazerSession(device: HidDevice, options: RazerSessionOptions = {}): RazerSession {
  const match = matchRazerAdapter(device);
  const feature = requireTransport(device, ['feature']);
  if (!match || !feature)
    throw new DeviceError('unsupported', 'No reviewed Razer configuration adapter matches this HID device.');
  return new Session(feature, match, options);
}
