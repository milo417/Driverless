import type { DeviceSettingGroup } from './settings-types';
import type { DeviceRuntimeState } from './runtime';
import { PULSAR_DEVICES } from './adapter-metadata';
import type { HidCollection, HidDevice, HidReport } from '../hid';
import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport } from './core/transport';
import type { WriteTarget } from './core/write-gate';
import {
  decodePulsarVMouseLed,
  decodePulsarVDongleLed,
  encodePulsarVMouseLedWrite,
  encodePulsarVDongleLedWrite,
  encodePulsarVDpiColorWrite,
  decodePulsarVAngleTune,
  encodePulsarVAngleTuneWrite,
  encodePulsarVAngleSnapWrite,
  readPulsarVBoolean,
  readPulsarVDpi,
  readPulsarVProfile,
  readPulsarVSelection,
  readPulsarVPolling,
  readPulsarVBattery,
  type PulsarVReadIssue,
  decodePulsarVFirmware,
  decodePulsarVPid,
  decodePulsarVProfile,
  decodePulsarVReply,
  decodePulsarVSelection,
  encodePulsarVRead,
  encodePulsarVDpiWrite,
  encodePulsarVSelectionWrite,
  encodePulsarVPollingWrite,
  PULSAR_V_POLLING_RATES,
  encodePulsarVLodWrite,
  encodePulsarVMotionSyncWrite,
  PULSAR_V_LOD,
  type PulsarVDpiStage,
  type PulsarVQuery
} from './pulsar-vmouse-codec';

export interface PulsarVAdapterMatch {
  adapterId: 'pulsar-vmouse-config';
  model: string;
  vendorId: number;
  productId: number;
  connection: 'wired' | 'receiver';
  expectedMousePid: number;
  writeMode: 'experimental-device';
  hardwareVerified: false;
  evidence: string[];
}
export interface PulsarVDeviceState {
  adapterId: 'pulsar-vmouse-config';
  model: string;
  protocolVersion: 'Pulsar vMouse report 14';
  connection: 'wired' | 'receiver';
  hardwareVerified: false;
  identityVerified: false;
  /** 'read-only' whenever a value in the reply could not be decoded. */
  writeMode: 'experimental-device' | 'read-only';
  /** Withheld whole when the stage table cannot be trusted; never published short. */
  dpi?: NonNullable<DeviceRuntimeState['dpi']>;
  activeDpiStage?: NonNullable<DeviceRuntimeState['activeDpiStage']>;
  pollingRate?: NonNullable<DeviceRuntimeState['pollingRate']>;
  /** Names the field that could not be read. Present only alongside writeMode 'read-only'. */
  featureIssues?: DeviceRuntimeState['featureIssues'];
  liftOffDistance?: { current: number; options: number[] };
  motionSync?: { current: boolean };
  angleSnapping?: { current: boolean };
  angleTuning?: { current: number; min: number; max: number; step: number };
  settingGroups?: DeviceSettingGroup[];
  dpiColors?: { colors: { r: number; g: number; b: number }[] };
  evidenceLevel: 'source-reviewed-synthetic-tested';
  telemetry: {
    mouseLed?: number[];
    dongleLed?: number;
    sensorSettings?: number[];
    angleSnapRaw?: number;
    angleTuneRaw?: number[];
    dpiStageColors: number[][];
    liftOffDistanceRaw?: number;
    firmware: string;
    activeProfile?: number;
    dpiX?: number;
    dpiY?: number;
    dpiStages?: PulsarVDpiStage[];
    activeStage?: number;
    pollingRateHz?: number;
    batteryPercent?: number | null;
    charging?: boolean;
    mouseProductId: number;
    wirelessConnected?: boolean;
  };
}
export interface PulsarVSessionOptions {
  hidApi?: HidHost;
  timeoutMs?: number;
  commandIntervalMs?: number;
}
export interface PulsarVReadSession extends EventTarget {
  connect(): Promise<PulsarVDeviceState>;
  read(): Promise<PulsarVDeviceState>;
  setDpi(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setPollingRate(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setDpiColor(
    stage: number,
    color: { r: number; g: number; b: number },
    consent?: { confirm: true }
  ): Promise<PulsarVDeviceState>;
  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setAngleTuning(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState>;
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<PulsarVDeviceState>;
  cancel(): void;
  disconnect(): Promise<void>;
}
const SOURCES = ['https://bbb.pulsar.gg/vMouse/assets/index--Ohq-9Y9.js', 'https://bbb.pulsar.gg/cfg.json'];

function reportBits(report: HidReport): number {
  if (!Array.isArray(report.items) || !report.items.length || report.items.length > 64) {
    return -1;
  }
  let bits = 0;
  for (const item of report.items) {
    if (
      !item ||
      !Number.isInteger(item.reportCount) ||
      !Number.isInteger(item.reportSize) ||
      item.reportSize < 1 ||
      item.reportSize > 32 ||
      item.reportCount < 1 ||
      item.reportCount > 1024
    ) {
      return -1;
    }
    bits += item.reportCount * item.reportSize;
  }
  return bits;
}
export function matchPulsarVAdapter(device: HidDevice): PulsarVAdapterMatch | null {
  if (
    !device ||
    device.vendorId !== 0x3710 ||
    !Number.isInteger(device.productId) ||
    !Object.prototype.hasOwnProperty.call(PULSAR_DEVICES, device.productId) ||
    !Array.isArray(device.collections) ||
    device.collections.length > 64
  ) {
    return null;
  }
  const pending: {
    collection: HidCollection;
    depth: number;
    protectedParent: boolean;
  }[] = device.collections.map(collection => ({ collection, depth: 0, protectedParent: false }));
  let count = 0;
  let channels = 0;
  let valid = 0;
  while (pending.length) {
    const { collection, depth, protectedParent } = pending.shift()!;
    if (
      ++count > 64 ||
      depth > 8 ||
      !collection ||
      !Array.isArray(collection.featureReports) ||
      !Array.isArray(collection.children)
    ) {
      return null;
    }
    if (
      !Number.isInteger(collection.usagePage) ||
      collection.usagePage < 0 ||
      collection.usagePage > 65535 ||
      !Number.isInteger(collection.usage) ||
      collection.usage < 0 ||
      collection.usage > 65535
    ) {
      return null;
    }
    const protectedCollection = protectedParent || collection.usagePage < 0xff00;
    for (const report of collection.featureReports) {
      if (!report) {
        return null;
      }
      if (report.reportId !== 14) {
        continue;
      }
      channels++;
      if (
        !protectedCollection &&
        collection.usagePage === 0xff05 &&
        collection.usage === 1 &&
        reportBits(report) === 504
      ) {
        valid++;
      }
    }
    pending.push(
      ...collection.children.map(child => ({
        collection: child,
        depth: depth + 1,
        protectedParent: protectedCollection
      }))
    );
  }
  if (channels !== 1 || valid !== 1) {
    return null;
  }
  return {
    adapterId: 'pulsar-vmouse-config',
    model: 'Pulsar eS Xlite',
    vendorId: device.vendorId,
    productId: device.productId,
    connection: PULSAR_DEVICES[device.productId],
    expectedMousePid: 0x9604,
    writeMode: 'experimental-device',
    hardwareVerified: false,
    evidence: [...SOURCES]
  };
}

class Session extends HidSession<PulsarVDeviceState> implements PulsarVReadSession {
  private readonly interval: number;
  private queried = false;
  constructor(
    device: HidTransport,
    private readonly match: PulsarVAdapterMatch,
    options: PulsarVSessionOptions
  ) {
    super(device, options, { label: 'Pulsar', timeoutMs: options.timeoutMs ?? 1800 });
    this.interval = options.commandIntervalMs ?? 80;
  }
  protected identityHolds(): boolean {
    return matchPulsarVAdapter(this.device)?.productId === this.match.productId;
  }
  /** A vendor delay. A zero delay schedules no timer, only the check. */
  private async pause(milliseconds: number): Promise<void> {
    if (milliseconds) await this.sleep(milliseconds);
    else this.check();
  }
  private async query(
    operation: PulsarVQuery['operation'],
    stage?: number,
    optional = false
  ): Promise<Uint8Array> {
    if (this.queried) {
      await this.pause(this.interval);
    }
    const query: PulsarVQuery = { operation, ...(stage === undefined ? {} : { stage }) };
    await this.io(() => this.device.sendFeatureReport!(14, encodePulsarVRead(query)));
    this.queried = true;
    // The OEM's fourth readDongleLed argument limits host polling, not payload.
    const attempts = operation === 'dongle-led' ? 5 : 8;
    for (let attempt = 0; attempt < attempts; attempt++) {
      const view = await this.io(() => this.device.receiveFeatureReport!(14));
      let reply;
      try {
        reply = decodePulsarVReply(view, query);
      } catch (error) {
        // Only completed feature replies can mark an optional query unsupported.
        // A failed/hung send or receive remains terminal; never overlap it with
        // another request. Older firmware can reject an unimplemented command.
        if (optional) return new Uint8Array();
        throw error;
      }
      this.check();
      if (reply.status === 'data') {
        return reply.payload;
      }
      if (attempt < attempts - 1) {
        await this.pause(10);
      }
    }
    if (optional) return new Uint8Array();
    throw this.fail('device-not-ready', 'Pulsar device stayed pending. Reconnect before retrying.');
  }
  connect(): Promise<PulsarVDeviceState> {
    return this.enqueue(async () => {
      if (!this.owned) await this.open();
      return this.readState();
    });
  }
  private async identity(): Promise<{
    mouseProductId: number;
    wirelessConnected: boolean | null;
    issue?: PulsarVReadIssue;
  }> {
    const mouseProductId = decodePulsarVPid(await this.query('mouse-pid'));
    if (mouseProductId !== this.match.expectedMousePid) {
      throw this.fail(
        'unsupported',
        'Pulsar attached mouse PID does not match the reviewed eS Xlite identity.'
      );
    }
    const link = readPulsarVBoolean(await this.query('wireless'), 'wireless link');
    // An explicit "no mouse" is still fatal: there is nothing behind the receiver to read.
    // A byte that is neither state degrades instead, because it does not say that.
    if (this.match.connection === 'receiver' && link.value === false) {
      throw this.fail('device-not-ready', 'Pulsar receiver has no connected mouse.');
    }
    return { mouseProductId, wirelessConnected: link.value, ...(link.issue ? { issue: link.issue } : {}) };
  }
  private async readState(publish = true): Promise<PulsarVDeviceState> {
    this.requireOpen();
    const issues: PulsarVReadIssue[] = [];
    const identity = await this.identity();
    if (identity.issue) issues.push(identity.issue);
    const profileReading = readPulsarVProfile(await this.query('profile'));
    if (profileReading.issue) issues.push(profileReading.issue);
    const profile = profileReading.value;
    const firmware = decodePulsarVFirmware(await this.query('firmware'));
    const selectionReading = readPulsarVSelection(await this.query('dpi-selection'));
    if (selectionReading.issue) issues.push(selectionReading.issue);
    const selection = selectionReading.value;
    const stageReadings: { value: PulsarVDpiStage | null; issue?: PulsarVReadIssue }[] = [];
    const dpiStageColors: number[][] = [];
    // Without a trusted count there is no stage list to read, so none is requested.
    for (let stage = 1; selection && stage <= selection.count; stage++) {
      const reading = readPulsarVDpi(await this.query('dpi-value', stage), stage);
      if (reading.issue) issues.push(reading.issue);
      stageReadings.push(reading);
      dpiStageColors.push([...(await this.query('dpi-color', stage, true))]);
    }
    const stagesUsable = selection !== null && stageReadings.every(reading => reading.value !== null);
    const stages: PulsarVDpiStage[] = stagesUsable ? stageReadings.map(reading => reading.value!) : [];
    const rateReading = readPulsarVPolling(await this.query('polling-rate'));
    if (rateReading.issue) issues.push(rateReading.issue);
    const rate = rateReading.value;
    const mouseLedReply = await this.query('mouse-led', undefined, true);
    const dongleLedReply =
      this.match.connection === 'receiver'
        ? await this.query('dongle-led', undefined, true)
        : new Uint8Array();
    const sensorSettings = await this.query('sensor-settings', undefined, true);
    const lodReply = await this.query('lod', undefined, true);
    const snapReply = await this.query('angle-snap', undefined, true);
    const tuneReply = await this.query('angle-tune', undefined, true);
    const mouseLedAgain = await this.query('mouse-led', undefined, true);
    const dongleLedAgain =
      this.match.connection === 'receiver'
        ? await this.query('dongle-led', undefined, true)
        : new Uint8Array();
    if (
      JSON.stringify([...mouseLedReply]) !== JSON.stringify([...mouseLedAgain]) ||
      JSON.stringify([...dongleLedReply]) !== JSON.stringify([...dongleLedAgain])
    )
      throw this.fail('changed-during-read', 'Pulsar lighting changed during the read.');
    const sensorAgain = await this.query('sensor-settings', undefined, true);
    const lodAgain = await this.query('lod', undefined, true);
    const snapAgain = await this.query('angle-snap', undefined, true);
    const tuneAgain = await this.query('angle-tune', undefined, true);
    if (
      JSON.stringify([...snapReply]) !== JSON.stringify([...snapAgain]) ||
      JSON.stringify([...tuneReply]) !== JSON.stringify([...tuneAgain])
    )
      throw this.fail('changed-during-read', 'Pulsar angle controls changed during the read.');
    for (let stage = 1; selection && stage <= selection.count; stage++) {
      const repeated = [...(await this.query('dpi-color', stage, true))];
      if (JSON.stringify(repeated) !== JSON.stringify(dpiStageColors[stage - 1]))
        throw this.fail('changed-during-read', 'Pulsar DPI colors changed during the read.');
    }
    const angle = decodePulsarVAngleTune(tuneReply);
    const sensorKnown =
      sensorSettings.length === 2 && [...sensorSettings].every(byte => [0, 1].includes(byte));
    if (
      JSON.stringify([...sensorSettings]) !== JSON.stringify([...sensorAgain]) ||
      JSON.stringify([...lodReply]) !== JSON.stringify([...lodAgain])
    )
      throw this.fail('changed-during-read', 'Pulsar advanced controls changed during the read.');
    const lod =
      lodReply.length === 1 ? PULSAR_V_LOD.find(([, code]) => code === lodReply[0])?.[0] : undefined;
    const batteryReading = readPulsarVBattery(await this.query('battery'));
    if (batteryReading.issue) issues.push(batteryReading.issue);
    const batteryPercent = batteryReading.value;
    const chargingReading = readPulsarVBoolean(await this.query('charging'), 'charging');
    if (chargingReading.issue) issues.push(chargingReading.issue);
    const charging = chargingReading.value;
    // Optional angle/color reads extend the snapshot. Recheck every DPI axis
    // and polling rate after them so a late change cannot pass preflight or
    // publish a successful write with settings that were only read earlier.
    // Compared through the whole reading, so a value that stayed unreadable is stable rather
    // than an error, while one that actually moved is still caught.
    for (let stage = 1; selection && stage <= selection.count; stage++) {
      const repeated = readPulsarVDpi(await this.query('dpi-value', stage), stage);
      if (JSON.stringify(repeated) !== JSON.stringify(stageReadings[stage - 1]))
        throw this.fail('changed-during-read', 'Pulsar DPI values changed during the read.');
    }
    if (readPulsarVPolling(await this.query('polling-rate')).value !== rate)
      throw this.fail('changed-during-read', 'Pulsar polling rate changed during the read.');
    if (readPulsarVProfile(await this.query('profile')).value !== profile) {
      throw this.fail('changed-during-read', 'Pulsar profile changed during the read.');
    }
    const finalSelection = readPulsarVSelection(await this.query('dpi-selection')).value;
    if (finalSelection?.count !== selection?.count || finalSelection?.active !== selection?.active) {
      throw this.fail('changed-during-read', 'Pulsar DPI selection changed during the read.');
    }
    const finalIdentity = await this.identity();
    if (finalIdentity.wirelessConnected !== identity.wirelessConnected) {
      throw this.fail('changed-during-read', 'Pulsar connection changed during the read.');
    }
    if (decodePulsarVFirmware(await this.query('firmware')) !== firmware)
      throw this.fail('changed-during-read', 'Pulsar firmware changed during the read.');
    this.check();
    const active = stagesUsable ? stages[selection!.active - 1] : undefined;
    const settingGroups: DeviceSettingGroup[] = [];
    const mouseLed = decodePulsarVMouseLed(mouseLedReply),
      dongleLed = decodePulsarVDongleLed(dongleLedReply);
    if (mouseLed)
      settingGroups.push({
        id: 'mouseLed',
        label: { zh: '鼠标灯光', en: 'Mouse lighting' },
        section: 'lighting',
        fields: [
          {
            key: 'enabled',
            label: { zh: '鼠标灯光开关', en: 'Mouse light enabled' },
            kind: 'boolean',
            current: Number(mouseLed.enabled)
          },
          {
            key: 'brightness',
            label: { zh: '灯光亮度', en: 'Light brightness' },
            kind: 'number',
            current: mouseLed.brightness,
            min: 1,
            max: 10,
            step: 1
          }
        ]
      });
    if (dongleLed !== undefined)
      settingGroups.push({
        id: 'dongleLed',
        label: { zh: '接收器指示灯', en: 'Receiver indicator' },
        section: 'lighting',
        fields: [
          {
            key: 'enabled',
            label: { zh: '接收器指示灯开关', en: 'Receiver indicator enabled' },
            kind: 'boolean',
            current: Number(dongleLed)
          }
        ]
      });
    if (sensorKnown)
      settingGroups.push({
        id: 'sensorMode',
        label: { zh: '传感器模式', en: 'Sensor mode' },
        section: 'performance',
        fields: [
          {
            key: 'mode',
            label: { zh: '模式', en: 'Mode' },
            kind: 'number',
            current: sensorSettings[0],
            options: [0, 1],
            optionLabels: { 0: { zh: '标准', en: 'Standard' }, 1: { zh: '游戏', en: 'Gaming' } }
          }
        ]
      });
    const colorsKnown = dpiStageColors.every((color, index) => color.length === 4 && color[0] === index + 1);
    const state: PulsarVDeviceState = {
      adapterId: 'pulsar-vmouse-config',
      model: this.match.model,
      protocolVersion: 'Pulsar vMouse report 14',
      connection: this.match.connection,
      hardwareVerified: false,
      identityVerified: false,
      // Every write re-reads and compares the whole snapshot, so one undecoded field stops all of them.
      writeMode: issues.length ? 'read-only' : 'experimental-device',
      // Withheld whole rather than shortened: a partial list would read as if a later
      // stage's value belonged to an earlier stage number.
      ...(active && selection
        ? {
            dpi: {
              current: active.x,
              min: 50,
              max: 42000,
              step: 1,
              axes: active.bound ? 'xy' : 'x',
              stageAxes: Object.fromEntries(
                stages.map((stage, index) => [index + 1, stage.bound ? 'xy' : 'x'])
              ),
              editableStages: stages.map((_stage, index) => index + 1)
            },
            activeDpiStage: { current: selection.active, options: stages.map((_stage, index) => index + 1) }
          }
        : {}),
      ...(rate === null ? {} : { pollingRate: { current: rate, options: [...PULSAR_V_POLLING_RATES] } }),
      ...(issues.length
        ? {
            featureIssues: issues.map(issue => ({
              feature:
                issue.field === 'polling-rate'
                  ? ('polling-rate' as const)
                  : issue.field === 'battery'
                    ? ('power' as const)
                    : ('dpi' as const),
              kind: 'limitation' as const,
              label:
                issue.field === 'polling-rate'
                  ? { zh: '回报率暂不可读', en: 'Polling rate unreadable' }
                  : issue.field === 'battery'
                    ? { zh: '电量暂不可读', en: 'Battery unreadable' }
                    : { zh: '部分设置暂不可读', en: 'Some settings unreadable' },
              message: `Pulsar ${issue.field}${issue.stage === undefined ? '' : ` (stage ${issue.stage})`}: ${issue.reason}`
            }))
          }
        : {}),
      ...(lod === undefined
        ? {}
        : { liftOffDistance: { current: lod, options: PULSAR_V_LOD.map(([mm]) => mm) } }),
      ...(sensorKnown ? { motionSync: { current: sensorSettings[1] === 1 } } : {}),
      ...(settingGroups.length ? { settingGroups } : {}),
      ...(colorsKnown ? { dpiColors: { colors: dpiStageColors.map(([, r, g, b]) => ({ r, g, b })) } } : {}),
      ...(snapReply.length === 1 && [0, 1].includes(snapReply[0])
        ? { angleSnapping: { current: snapReply[0] === 1 } }
        : {}),
      ...(angle === undefined ? {} : { angleTuning: { current: angle, min: -30, max: 30, step: 1 } }),
      evidenceLevel: 'source-reviewed-synthetic-tested',
      telemetry: {
        dpiStageColors,
        ...(mouseLedReply.length === 2 ? { mouseLed: [...mouseLedReply] } : {}),
        ...(dongleLedReply.length === 1 ? { dongleLed: dongleLedReply[0] } : {}),
        ...(snapReply.length === 1 ? { angleSnapRaw: snapReply[0] } : {}),
        ...(tuneReply.length === 2 ? { angleTuneRaw: [...tuneReply] } : {}),
        ...(sensorSettings.length === 2 ? { sensorSettings: [...sensorSettings] } : {}),
        ...(lodReply.length === 1 ? { liftOffDistanceRaw: lodReply[0] } : {}),
        firmware,
        ...(profile === null ? {} : { activeProfile: profile }),
        ...(active && selection
          ? { dpiX: active.x, dpiY: active.y, dpiStages: stages, activeStage: selection.active }
          : {}),
        ...(rate === null ? {} : { pollingRateHz: rate }),
        ...(batteryReading.issue ? {} : { batteryPercent }),
        ...(charging === null ? {} : { charging }),
        mouseProductId: identity.mouseProductId,
        ...(identity.wirelessConnected === null ? {} : { wirelessConnected: identity.wirelessConnected })
      }
    };
    if (publish) return this.showState(state);
    return structuredClone(state);
  }
  read(): Promise<PulsarVDeviceState> {
    return this.enqueue(() => this.readState());
  }

  /** Every write frame goes out here. */
  private async submit(frame: Uint8Array<ArrayBuffer>) {
    await this.sending(async () => {
      await this.pause(this.interval);
      await this.io(() => this.device.sendFeatureReport!(14, frame));
      this.queried = true;
      // The official SET returns transport completion, not a device ACK.
      await this.pause(this.interval);
    });
  }
  private sameSettings(a: PulsarVDeviceState, b: PulsarVDeviceState): boolean {
    const pick = (s: PulsarVDeviceState) => {
      const t = s.telemetry;
      return [
        t.firmware,
        t.activeProfile,
        t.mouseProductId,
        t.wirelessConnected,
        t.activeStage,
        t.dpiStages,
        t.pollingRateHz,
        t.sensorSettings,
        t.liftOffDistanceRaw,
        t.angleSnapRaw,
        t.angleTuneRaw,
        t.dpiStageColors,
        t.mouseLed,
        t.dongleLed
      ];
    };
    return JSON.stringify(pick(a)) === JSON.stringify(pick(b));
  }
  private change(
    target: WriteTarget,
    kind:
      | 'dpi'
      | 'dpi-stage'
      | 'active-stage'
      | 'rate'
      | 'lod'
      | 'motion-sync'
      | 'angle-snap'
      | 'angle-tune'
      | 'sensor-mode',
    value: number,
    consent?: { confirm: true },
    requestedStage?: number
  ): Promise<PulsarVDeviceState> {
    return this.writeSetting(target, consent, () => {
      const valid =
        kind === 'lod'
          ? PULSAR_V_LOD.some(([mm]) => mm === value)
          : Number.isInteger(value) &&
            (kind === 'rate'
              ? (PULSAR_V_POLLING_RATES as readonly number[]).includes(value)
              : ['motion-sync', 'angle-snap', 'sensor-mode'].includes(kind)
                ? [0, 1].includes(value)
                : kind === 'angle-tune'
                  ? value >= -30 && value <= 30
                  : kind === 'active-stage' || (value >= 50 && value <= 42000));
      if (!valid)
        throw this.fail('invalid-value', 'Invalid Pulsar setting value.', {
          keepSession: true,
          setting: target.setting
        });
      if (!this.state)
        throw this.fail('stale', 'Read the Pulsar configuration before writing.', {
          keepSession: true,
          setting: target.setting
        });
      if (kind === 'lod' && !this.state.liftOffDistance)
        throw this.fail('unavailable', 'Pulsar LOD is unavailable in the displayed configuration.', {
          keepSession: true,
          setting: 'liftOffDistance'
        });
      if (kind === 'motion-sync' && (!this.state.motionSync || ![0, 1].includes(value)))
        throw this.fail('unavailable', 'Pulsar MotionSync is unavailable in the displayed configuration.', {
          keepSession: true,
          setting: 'motionSync'
        });
      if (kind === 'angle-snap' && !this.state.angleSnapping)
        throw this.fail('unavailable', 'Pulsar angle snapping is unavailable.', {
          keepSession: true,
          setting: 'angleSnapping'
        });
      if (kind === 'angle-tune' && !this.state.angleTuning)
        throw this.fail('unavailable', 'Pulsar angle tuning is unavailable.', {
          keepSession: true,
          setting: 'angleTuning'
        });
      if (kind === 'sensor-mode' && !this.state.settingGroups?.some(group => group.id === 'sensorMode'))
        throw this.fail('unavailable', 'Pulsar sensor mode is unavailable.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      // writeSetting() refused a read-only state, so every control below was published.
      const targetStage =
        kind === 'dpi'
          ? this.state.activeDpiStage!.current
          : kind === 'dpi-stage'
            ? requestedStage
            : undefined;
      if (
        kind === 'dpi-stage' &&
        (!Number.isInteger(targetStage) || !this.state.dpi!.editableStages?.includes(targetStage!))
      )
        throw this.fail('unavailable', 'Pulsar DPI stage is not enabled.', {
          keepSession: true,
          setting: 'dpiStage'
        });
      if (kind === 'active-stage' && !this.state.activeDpiStage!.options.includes(value))
        throw this.fail('unavailable', 'Pulsar DPI stage is not enabled.', {
          keepSession: true,
          setting: 'activeDpiStage'
        });
      // Bind consent to the published settings now, not when this queue entry runs.
      const displayed = structuredClone(this.state);
      return async () => {
        if (!this.state || !this.sameSettings(displayed, this.state))
          throw this.fail(
            'stale',
            'Pulsar settings changed since this edit was requested. Reconnect and read again before applying the change.'
          );
        const before = await this.readState(false);
        // Re-checked on the fresh read: the displayed snapshot is not trusted at the write boundary.
        if (before.writeMode === 'read-only')
          throw this.fail(
            'read-only',
            `Pulsar is read-only because a value could not be decoded: ${(before.featureIssues ?? []).map(issue => issue.message).join('; ')}`
          );
        if (!this.sameSettings(displayed, before))
          throw this.fail('stale', 'Pulsar settings changed. Read again before applying the change.');
        if (kind === 'dpi-stage' && !before.dpi!.editableStages?.includes(targetStage!))
          throw this.fail('unavailable', 'Pulsar DPI stage is not enabled.', { setting: 'dpiStage' });
        if (kind === 'active-stage' && !before.activeDpiStage!.options.includes(value))
          throw this.fail('unavailable', 'Pulsar DPI stage is not enabled.', { setting: 'activeDpiStage' });
        const current =
          kind === 'angle-snap'
            ? Number(before.angleSnapping!.current)
            : kind === 'angle-tune'
              ? before.angleTuning!.current
              : kind === 'sensor-mode'
                ? before.telemetry.sensorSettings![0]
                : kind === 'lod'
                  ? before.liftOffDistance!.current
                  : kind === 'motion-sync'
                    ? Number(before.motionSync!.current)
                    : kind === 'rate'
                      ? before.pollingRate!.current
                      : kind === 'active-stage'
                        ? before.activeDpiStage!.current
                        : before.telemetry.dpiStages![targetStage! - 1].x;
        const targetDpiStage =
          kind === 'dpi' || kind === 'dpi-stage' ? before.telemetry.dpiStages![targetStage! - 1] : undefined;
        if (current === value && (!targetDpiStage?.bound || targetDpiStage.y === value))
          return this.showState(before);
        const expected = structuredClone(before);
        if (kind === 'dpi' || kind === 'dpi-stage') {
          const active = expected.telemetry.activeStage!,
            stage = expected.telemetry.dpiStages![targetStage! - 1];
          stage.x = value;
          if (stage.bound) stage.y = value;
          await this.submit(encodePulsarVDpiWrite(targetStage!, stage.x, stage.y, stage.bound));
          // The official DPI setter re-submits the same count and active stage.
          // Check they are still current before this second command.
          const profile = decodePulsarVProfile(await this.query('profile'));
          const selection = decodePulsarVSelection(await this.query('dpi-selection'));
          const identity = await this.identity();
          if (
            profile !== before.telemetry.activeProfile ||
            selection.count !== before.telemetry.dpiStages!.length ||
            selection.active !== active ||
            identity.wirelessConnected !== before.telemetry.wirelessConnected
          )
            throw this.fail(
              'changed-during-read',
              'Pulsar context changed after DPI submission. Reconnect to inspect the device.'
            );
          await this.submit(encodePulsarVSelectionWrite(selection.count, active));
        } else if (kind === 'lod') {
          expected.telemetry.liftOffDistanceRaw = PULSAR_V_LOD.find(([mm]) => mm === value)![1];
          await this.submit(encodePulsarVLodWrite(value));
        } else if (kind === 'motion-sync') {
          expected.telemetry.sensorSettings![1] = value;
          await this.submit(encodePulsarVMotionSyncWrite(before.telemetry.sensorSettings![0], value === 1));
        } else if (kind === 'sensor-mode') {
          expected.telemetry.sensorSettings![0] = value;
          await this.submit(encodePulsarVMotionSyncWrite(value, before.telemetry.sensorSettings![1] === 1));
        } else if (kind === 'angle-snap') {
          expected.telemetry.angleSnapRaw = value;
          await this.submit(encodePulsarVAngleSnapWrite(value === 1));
        } else if (kind === 'angle-tune') {
          expected.telemetry.angleTuneRaw = [Number(value !== 0), value & 255];
          await this.submit(encodePulsarVAngleTuneWrite(value));
        } else if (kind === 'active-stage') {
          expected.telemetry.activeStage = value;
          await this.submit(encodePulsarVSelectionWrite(expected.telemetry.dpiStages!.length, value));
        } else {
          expected.telemetry.pollingRateHz = value;
          await this.submit(encodePulsarVPollingWrite(value));
        }
        const after = await this.verifying(() => this.readState(false));
        if (!this.sameSettings(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Pulsar write readback did not match. Reconnect to inspect the device.'
          );
        return this.showState(after);
      };
    });
  }
  setDpi(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    return this.change({ setting: 'dpi' }, 'dpi', value, consent);
  }
  setDpiStage(stage: number, value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    return this.change({ setting: 'dpiStage', item: stage }, 'dpi-stage', value, consent, stage);
  }
  setActiveDpiStage(stage: number, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    return this.change({ setting: 'activeDpiStage', item: stage }, 'active-stage', stage, consent);
  }
  setPollingRate(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    return this.change({ setting: 'pollingRate' }, 'rate', value, consent);
  }

  setLiftOffDistance(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    return this.change({ setting: 'liftOffDistance' }, 'lod', value, consent);
  }
  setMotionSync(value: boolean, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    if (typeof value !== 'boolean')
      return Promise.reject(
        this.fail('invalid-value', 'Pulsar MotionSync requires a boolean.', {
          keepSession: true,
          setting: 'motionSync'
        })
      );
    return this.change({ setting: 'motionSync' }, 'motion-sync', Number(value), consent);
  }

  setAngleSnapping(value: boolean, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    if (typeof value !== 'boolean')
      return Promise.reject(
        this.fail('invalid-value', 'Pulsar angle snapping requires a boolean.', {
          keepSession: true,
          setting: 'angleSnapping'
        })
      );
    return this.change({ setting: 'angleSnapping' }, 'angle-snap', Number(value), consent);
  }
  setAngleTuning(value: number, consent?: { confirm: true }): Promise<PulsarVDeviceState> {
    return this.change({ setting: 'angleTuning' }, 'angle-tune', value, consent);
  }
  private changeLighting(
    id: 'mouseLed' | 'dongleLed',
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<PulsarVDeviceState> {
    return this.writeSetting({ setting: 'settingGroup', item: id }, consent, () => {
      const keys = id === 'mouseLed' ? ['enabled', 'brightness'] : ['enabled'];
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== keys.length ||
        !keys.every(key => Object.hasOwn(values, key))
      )
        throw this.fail('invalid-value', 'Invalid Pulsar lighting fields.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      const { enabled, brightness } = values;
      if (
        ![0, 1].includes(enabled) ||
        (id === 'mouseLed' && (!Number.isInteger(brightness) || brightness < 1 || brightness > 10))
      )
        throw this.fail('invalid-value', 'Invalid Pulsar lighting value.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      if (!this.state)
        throw this.fail('stale', 'Read the Pulsar configuration before writing.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      if (
        (id === 'dongleLed' && this.match.connection !== 'receiver') ||
        !this.state.settingGroups?.some(group => group.id === id)
      )
        throw this.fail('unavailable', 'Pulsar lighting is unavailable in the displayed configuration.', {
          keepSession: true,
          setting: 'settingGroup'
        });
      const displayed = structuredClone(this.state);
      return async () => {
        if (!this.state || !this.sameSettings(displayed, this.state))
          throw this.fail('stale', 'Pulsar settings changed since this lighting edit was requested.');
        const before = await this.readState(false);
        if (before.writeMode === 'read-only')
          throw this.fail(
            'read-only',
            `Pulsar is read-only because a value could not be decoded: ${(before.featureIssues ?? []).map(issue => issue.message).join('; ')}`
          );
        if (!this.sameSettings(displayed, before) || !before.settingGroups?.some(group => group.id === id))
          throw this.fail('stale', 'Pulsar lighting or settings changed before the edit.');
        const expected = structuredClone(before);
        if (id === 'mouseLed') expected.telemetry.mouseLed = [enabled, brightness];
        else expected.telemetry.dongleLed = enabled;
        if (this.sameSettings(before, expected)) return this.showState(before);
        await this.submit(
          id === 'mouseLed'
            ? encodePulsarVMouseLedWrite(enabled === 1, brightness)
            : encodePulsarVDongleLedWrite(enabled === 1)
        );
        const after = await this.verifying(() => this.readState(false));
        if (after.writeMode === 'read-only' || !this.sameSettings(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Pulsar lighting readback did not confirm the complete writable settings. Reconnect to inspect the device.'
          );
        return this.showState(after);
      };
    });
  }
  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent?: { confirm: true }
  ): Promise<PulsarVDeviceState> {
    if (id === 'mouseLed' || id === 'dongleLed') return this.changeLighting(id, values, consent);
    if (id === 'sensorMode') {
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== 1 ||
        !Object.hasOwn(values, 'mode')
      )
        return Promise.reject(
          this.fail('invalid-value', 'Unsupported Pulsar setting group.', {
            keepSession: true,
            setting: 'settingGroup'
          })
        );
      return this.change({ setting: 'settingGroup', item: id }, 'sensor-mode', values.mode, consent);
    }
    return Promise.reject(
      this.fail('invalid-value', 'Unsupported Pulsar setting group.', {
        keepSession: true,
        setting: 'settingGroup'
      })
    );
  }

  setDpiColor(
    stage: number,
    values: { r: number; g: number; b: number },
    consent?: { confirm: true }
  ): Promise<PulsarVDeviceState> {
    return this.writeSetting({ setting: 'dpiColor', item: stage }, consent, () => {
      if (
        !values ||
        typeof values !== 'object' ||
        Array.isArray(values) ||
        Object.keys(values).length !== 3 ||
        !(['r', 'g', 'b'] as const).every(
          key =>
            Object.hasOwn(values, key) &&
            Number.isInteger(values[key]) &&
            values[key] >= 0 &&
            values[key] <= 255
        )
      )
        throw this.fail('invalid-value', 'Invalid Pulsar DPI color.', {
          keepSession: true,
          setting: 'dpiColor'
        });
      if (
        !this.state?.dpiColors ||
        !Number.isInteger(stage) ||
        stage < 1 ||
        stage > this.state.dpiColors.colors.length
      )
        throw this.fail('unavailable', 'Pulsar DPI stage color is unavailable.', {
          keepSession: true,
          setting: 'dpiColor'
        });
      const displayed = structuredClone(this.state),
        color = [stage, values.r, values.g, values.b];
      return async () => {
        if (!this.state || !this.sameSettings(displayed, this.state))
          throw this.fail('stale', 'Pulsar settings changed since this color edit was requested.');
        const before = await this.readState(false);
        if (before.writeMode === 'read-only')
          throw this.fail(
            'read-only',
            `Pulsar is read-only because a value could not be decoded: ${(before.featureIssues ?? []).map(issue => issue.message).join('; ')}`
          );
        if (!this.sameSettings(displayed, before))
          throw this.fail('stale', 'Pulsar settings changed before the color edit.');
        if (JSON.stringify(before.telemetry.dpiStageColors[stage - 1]) === JSON.stringify(color))
          return this.showState(before);
        const expected = structuredClone(before);
        expected.telemetry.dpiStageColors[stage - 1] = color;
        await this.submit(encodePulsarVDpiColorWrite(stage, color[1], color[2], color[3]));
        const after = await this.verifying(() => this.readState(false));
        if (!this.sameSettings(expected, after))
          throw this.fail(
            'readback-mismatch',
            'Pulsar color write readback did not match. Reconnect to inspect the device.'
          );
        return this.showState(after);
      };
    });
  }
}

export function createPulsarVSession(
  device: HidDevice,
  options: PulsarVSessionOptions = {}
): PulsarVReadSession {
  const match = matchPulsarVAdapter(device);
  const feature = requireTransport(device, ['feature']);
  if (!match || !feature) {
    throw new DeviceError(
      'unsupported',
      'No reviewed Pulsar vMouse configuration adapter matches this device.'
    );
  }
  return new Session(feature, match, options);
}
