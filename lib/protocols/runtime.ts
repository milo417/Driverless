import { DeviceError } from './core/device-error';
import { HidSession } from './core/session';
import { requireTransport, type HidHost, type HidTransport, type InputReport } from './core/transport';
import type { DpiOperationPort, DpiProjection } from './dpi-operations';
import type {
  DeviceButtonParameters,
  DeviceDpiTable,
  DeviceKeyboardBinding,
  DeviceMacroBinding,
  DeviceMacroEvent,
  DeviceMacroStore,
  DeviceSettingGroup
} from './settings-types';
import {
  hasLongChannel,
  hasShortChannel,
  HIDPP_DISCOVERY_SOURCE,
  isHidppDiscoveryIdentity
} from './hidpp-discovery';
import { HIDPP_MODELS } from './adapter-metadata';
import type { HidDevice } from '../hid';
import {
  decodeDpi,
  decodeDpiLimits,
  decodePollingOptions,
  decodePollingRate,
  encodeHidpp,
  validDpi
} from './hidpp-codec';
import {
  decodeExtendedCapabilities,
  decodeExtendedLodOptions,
  decodeExtendedParameters,
  encodeExtendedParameters,
  extendedDpiWritable,
  ExtendedDpiRangeDecoder,
  HIDPP_EXTENDED_MAX_PAGES,
  isExtendedDpiDegradable,
  validateExtendedParameters,
  type ExtendedDpiParameters,
  type ExtendedDpiSnapshot
} from './hidpp-extended-codec';
import type { DpiLimits } from './hidpp-codec';
import {
  HIDPP_DIRECT_MODELS,
  HIDPP_EXTENDED_RATES,
  HIDPP_PAIRED_MODELS,
  HIDPP_RECEIVER_SOURCE,
  HIDPP_ROUTING_SOURCE,
  decodeHidppExtendedRate,
  decodeHidppExtendedRates,
  decodeHidppIdentity,
  hidppHasBluetoothEvidence,
  hidppReceiverCandidate,
  hidppUsbRoutingCandidate,
  type HidppIdentity
} from './hidpp-routing';

export interface RuntimeAdapterMatch {
  adapterId: string;
  model: string;
  evidence: string[];
  vendorId: number;
  productId: number;
  /** Descriptor candidate: capabilities exist only after connect succeeds. */
  discovery?: 'protocol-handshake';
  connection: 'wired' | 'receiver' | 'unknown';
  hardwareVerified: false;
  writeMode: 'experimental-volatile' | 'experimental-device' | 'read-only';
}
export interface DeviceRuntimeState {
  adapterId: string;
  model: string;
  protocolVersion: string;
  connection?: 'wired' | 'receiver' | 'unknown';
  /** Profile or bank being edited; drafts must stay isolated between targets. */
  settingsTarget?: string;
  /** Registered DPI operations and separate observations, when migrated. */
  dpiControl?: DpiProjection;
  dpi?: {
    current: number;
    default?: number;
    min: number;
    max: number;
    step: number;
    values?: number[];
    editableStages?: number[];
    axes?: 'x' | 'xy';
    stageAxes?: Record<number, 'x' | 'xy'>;
  };
  /** Stored-stage editing independent of current-DPI and stage-selection capabilities. */
  dpiStageControls?: {
    min: number;
    max: number;
    step: number;
    values?: number[];
    stages: { stage: number; value: number }[];
    axes?: 'x' | 'xy';
    stageAxes?: Record<number, 'x' | 'xy'>;
  };
  /** Whole-table edits, including independent axes and the enabled stage count. */
  dpiTable?: DeviceDpiTable;
  dpiColors?: { colors: { r: number; g: number; b: number }[] };
  settingGroups?: DeviceSettingGroup[];
  macros?: DeviceMacroStore;
  /** Known read failures or implementation limits; absence is not hardware non-support. */
  featureIssues?: ({
    feature: 'buttons' | 'macros' | 'power' | 'dpi' | 'polling-rate' | 'profile' | 'sensor' | 'lighting';
    message: string;
  } & ({ kind: 'limitation'; label: { zh: string; en: string } } | { kind?: 'read' }))[];
  pollingRate?: { current: number; options: number[] };
  activeDpiStage?: { current: number; options: number[] };
  /** Without levels, values are millimeters; named levels retain protocol option IDs. */
  liftOffDistance?: {
    current: number;
    options: number[];
    levels?: Record<number, 'ultra-low' | 'low' | 'medium' | 'high'>;
  };
  debounce?: { current: number; min: number; max: number; step: number; values?: number[] };
  motionSync?: { current: boolean };
  angleSnapping?: { current: boolean };
  angleTuning?: { current: number; min: number; max: number; step: number };
  sleepTimeout?: { current: number; min: number; max: number; step: number; values?: number[] };
  buttonMappings?: { buttons: { id: number; current: number; options: number[] }[] };
  buttonActions?: {
    actions: {
      id: string;
      label: { zh: string; en: string };
      category?: 'mouse' | 'dpi' | 'sensor' | 'media' | 'keyboard' | 'macro';
    }[];
    keyboard?: {
      actionId: string;
      usages: { usage: number; label: { zh: string; en: string } }[];
      modifierMask: number;
      modifierOptions?: number[];
    };
    macro?: { actionId: string; modes: DeviceMacroBinding['mode'][] };
    parameters?: DeviceButtonParameters[];
    buttons: {
      id: number;
      label?: { zh: string; en: string };
      current: string;
      options: string[];
      keyboard?: DeviceKeyboardBinding;
      macro?: DeviceMacroBinding;
      macroSlots?: number[];
      parameters?: Record<string, number>;
    }[];
  };
  hardwareVerified: boolean;
  writeMode: 'experimental-volatile' | 'experimental-device' | 'read-only';
  telemetry?: {
    buttonAssignments?: { id: number; type: number; data: number[] }[];
    firmware?: string;
    activeProfile?: number;
    dpiX?: number;
    dpiY?: number;
    dpiStages?: { x: number; y: number }[];
    activeStage?: number;
    pollingRateHz?: number;
    batteryPercent?: number | null;
    charging?: boolean;
    /** Seconds from hardware; null is an observed disabled sentinel, undefined is unavailable. */
    sleepTimeoutSeconds?: number | null;
  };
}
export interface MouseSessionOptions {
  hidApi?: HidHost;
  timeoutMs?: number;
}
export interface MouseSession extends EventTarget {
  dpiOperations?: DpiOperationPort;
  connect(): Promise<DeviceRuntimeState>;
  read(): Promise<DeviceRuntimeState>;
  setDpi(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setPollingRate(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setDpiStage?(stage: number, value: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setDpiTable?(stages: { x: number; y: number }[], consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setDpiColor?(
    stage: number,
    color: { r: number; g: number; b: number },
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState>;
  setSettingGroup?(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState>;
  setActiveDpiStage?(stage: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setLiftOffDistance?(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setDebounce?(milliseconds: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setMotionSync?(enabled: boolean, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setAngleSnapping?(enabled: boolean, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setAngleTuning?(degrees: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setSleepTimeout?(minutes: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setButtonMapping?(button: number, action: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setButtonAction?(button: number, actionId: string, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setKeyboardBinding?(
    button: number,
    binding: DeviceKeyboardBinding,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState>;
  setButtonParameters?(
    button: number,
    actionId: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState>;
  setMacro?(
    slot: number,
    events: DeviceMacroEvent[],
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState>;
  deleteMacro?(slot: number, consent: { confirm: true }): Promise<DeviceRuntimeState>;
  setMacroBinding?(
    button: number,
    binding: DeviceMacroBinding,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState>;
  cancel(): void;
  disconnect(): Promise<void>;
}
const SOURCE = 'https://github.com/libratbag/libratbag/blob/b8d4d3ca1f4d6b23c664ffee2888b8eb669bee21/';

export function matchRuntimeAdapter(device: HidDevice): RuntimeAdapterMatch | null {
  const known =
    device.vendorId === 0x046d && Object.prototype.hasOwnProperty.call(HIDPP_MODELS, device.productId);
  const receiver = hidppReceiverCandidate(device),
    usb = hidppUsbRoutingCandidate(device);
  if (
    (!isHidppDiscoveryIdentity(device) && !receiver && !usb) ||
    !hasLongChannel(device) ||
    hidppHasBluetoothEvidence(device)
  )
    return null;
  if (receiver)
    return {
      adapterId: 'logitech-hidpp20-receiver',
      model: receiver.model,
      vendorId: device.vendorId,
      productId: device.productId,
      connection: 'receiver',
      hardwareVerified: false,
      discovery: 'protocol-handshake',
      writeMode: 'read-only',
      evidence: [HIDPP_ROUTING_SOURCE, HIDPP_RECEIVER_SOURCE]
    };
  if (usb)
    return {
      adapterId: 'logitech-hidpp20-discovered',
      model: usb.model,
      vendorId: device.vendorId,
      productId: device.productId,
      connection: 'wired',
      hardwareVerified: false,
      discovery: 'protocol-handshake',
      writeMode: 'read-only',
      evidence: [HIDPP_ROUTING_SOURCE, HIDPP_DISCOVERY_SOURCE]
    };
  // A vendor-listed name replaces the placeholder and nothing else: these stay
  // descriptor-discovered, connection unknown and read-only until the handshake.
  const listed = device.vendorId === 0x046d ? HIDPP_DIRECT_MODELS[device.productId] : undefined;
  return {
    adapterId: known ? 'logitech-hidpp20-wired' : 'logitech-hidpp20-discovered',
    model: known ? HIDPP_MODELS[device.productId] : (listed ?? 'Logitech HID++ endpoint'),
    vendorId: device.vendorId,
    productId: device.productId,
    connection: known ? 'wired' : 'unknown',
    hardwareVerified: false,
    discovery: known ? undefined : 'protocol-handshake',
    writeMode: known ? 'experimental-volatile' : 'read-only',
    evidence: [
      `${SOURCE}src/hidpp20.c`,
      known ? `${SOURCE}data/devices/logitech-g102-g203.device` : HIDPP_DISCOVERY_SOURCE
    ]
  };
}

const lastPingMarks = new WeakMap<HidTransport, number>();
/**
 * A HID++ error reply, or a pairing slot that did not answer. The probes and
 * optional reads that may fail catch it and go on; anywhere else it ends the session.
 */
class HidppProbeFailure extends DeviceError {}

/**
 * What a reply must echo (device index, feature index, function and software ID),
 * and whether a HID++ error reply goes back to the caller instead of ending the session.
 */
interface HidppRequest {
  target: number;
  feature: number;
  address: number;
  recoverable: boolean;
}

class HidppSession extends HidSession implements MouseSession {
  private dpiFeature = 0;
  private extendedDpiFeature = 0;
  private extendedDpi?: ExtendedDpiSnapshot;
  private rateFeature = 0;
  private extendedRateFeature = 0;
  private identityFeature = 0;
  private nameFeature = 0;
  private profileFeature = 0;
  private profileMode?: number;
  private identity?: HidppIdentity;
  private target = 0xff;
  private readonly routed: boolean;
  private readonly receiver: boolean;
  private softwareId = 0;

  private readonly shortInput: boolean;
  private readonly shortOutput: boolean;

  constructor(
    device: HidTransport,
    private readonly match: RuntimeAdapterMatch,
    options: MouseSessionOptions
  ) {
    // An error in the queue does not end the session by itself: the try/catch
    // blocks below end it, so a rejected setting value keeps the session open.
    super(device, options, {
      label: 'HID++',
      timeoutMs: options.timeoutMs ?? 1800,
      input: 'construct',
      openBeforeDeadline: true,
      queueErrors: 'keep',
      endOnIdentityChange: true
    });
    this.receiver = !!hidppReceiverCandidate(device);
    this.routed = this.receiver || !!hidppUsbRoutingCandidate(device);
    this.shortInput = hasShortChannel(device, 'inputReports');
    this.shortOutput = hasShortChannel(device, 'outputReports');
  }

  protected identityHolds(): boolean {
    return (
      this.device.vendorId === this.match.vendorId &&
      this.device.productId === this.match.productId &&
      !!matchRuntimeAdapter(this.device) &&
      hasShortChannel(this.device, 'inputReports') === this.shortInput &&
      hasShortChannel(this.device, 'outputReports') === this.shortOutput
    );
  }

  /**
   * The reply to `request`, a correlated HID++ error reply, or undefined when
   * the report belongs to something else. A malformed correlated reply, or an
   * error reply to a request that cannot recover, ends the session.
   */
  private reply(
    input: InputReport,
    request: HidppRequest
  ): { value: Uint8Array } | { error: DeviceError } | undefined {
    if (
      (input.reportId !== 0x11 && !(input.reportId === 0x10 && this.shortInput)) ||
      !(input.data instanceof DataView)
    )
      return undefined;
    const data = new Uint8Array(input.data.buffer, input.data.byteOffset, input.data.byteLength);
    if (data.length < 3 || data[0] !== request.target) return undefined;
    const normal = data[1] === request.feature && data[2] === request.address;
    const protocolError =
      (data[1] === 0xff || data[1] === 0x8f) && data[2] === request.feature && data[3] === request.address;
    if (!normal && !protocolError) return undefined;
    if (data.length !== (input.reportId === 0x11 ? 19 : 6))
      throw this.fail('protocol', 'HID 回复长度不符合已确认的报告描述。');
    if (protocolError) {
      const error = new HidppProbeFailure(
        'device-rejected',
        `设备拒绝 HID++ 请求 (0x${data[4].toString(16).padStart(2, '0')})。`
      );
      if (!request.recoverable) throw error;
      return { error };
    }
    return { value: data.slice(3) };
  }

  private async command(
    feature: number,
    command: number,
    parameters: readonly number[] = [],
    options: { target?: number; recoverable?: boolean; optionalReply?: boolean } = {}
  ): Promise<Uint8Array> {
    this.check();
    this.requireOpen();
    this.softwareId = (this.softwareId % 15) + 1;
    if (this.softwareId === 1 || this.softwareId === 8) this.softwareId++;
    const packet = encodeHidpp(feature, command, this.softwareId, parameters);
    packet[0] = options.target ?? this.target;
    const short = !this.receiver && packet[0] === 0xff && this.shortOutput && parameters.length <= 3;
    const request: HidppRequest = {
      target: packet[0],
      feature,
      address: packet[2],
      recoverable: options.recoverable === true || options.optionalReply === true
    };
    // request() registers the reply before sending: a fast device can reply before sendReport resolves.
    return this.request({
      send: () => this.device.sendReport!(short ? 0x10 : 0x11, short ? packet.slice(0, 6) : packet),
      accept: input => this.reply(input, request),
      // Only a pairing-slot probe whose send completed may time out without ending the session.
      onTimeout: sent =>
        options.recoverable && sent
          ? { error: new HidppProbeFailure('timeout', 'HID++ pairing slot did not answer.') }
          : 'end'
    });
  }

  private publish(state: DeviceRuntimeState): DeviceRuntimeState {
    this.check();
    return this.showState(state);
  }

  private async featureAt(id: number, target = this.target): Promise<Uint8Array> {
    try {
      return await this.command(0, 0, [id >> 8, id & 255], { target, recoverable: this.routed });
    } catch (error) {
      this.check();
      if (this.routed && error instanceof HidppProbeFailure) return new Uint8Array(16);
      throw error;
    }
  }

  private async selectTarget(): Promise<Uint8Array> {
    const targets = this.receiver ? [1, 2, 3, 4, 5, 6] : this.routed ? [0xff, 1] : [0xff];
    for (const target of targets) {
      const previousMark = lastPingMarks.get(this.device);
      const mark =
        previousMark === undefined ? crypto.getRandomValues(new Uint8Array(1))[0] : (previousMark + 1) & 255;
      lastPingMarks.set(this.device, mark);
      let protocol: Uint8Array;
      try {
        protocol = await this.command(0, 0x10, [0, 0, mark], { target, recoverable: this.routed });
      } catch (error) {
        this.check();
        if (this.routed && error instanceof HidppProbeFailure) continue;
        throw error;
      }
      if (protocol[2] !== mark) throw this.fail('protocol', 'HID++ 协议握手回应不匹配。');
      if (protocol[0] < 2 || protocol[0] > 4) {
        if (this.routed) continue;
        throw this.fail('unsupported', '此固件未报告可支持的 HID++ 2.x 至 4.x 协议。');
      }
      const extended = await this.featureAt(0x2202, target),
        dpi = await this.featureAt(0x2201, target),
        rate = await this.featureAt(0x8060, target);
      // G HUB checks the 2202 capability contract without a version whitelist.
      this.extendedDpiFeature = extended[0] && extended[0] < 0xfe ? extended[0] : 0;
      this.dpiFeature = dpi[0] && dpi[0] < 0xfe && dpi[2] <= 1 ? dpi[0] : 0;
      this.rateFeature = rate[0] && rate[0] < 0xfe && rate[2] === 0 ? rate[0] : 0;
      // A merged receiver's keyboard/admin endpoint is not the selected mouse.
      if (!this.dpiFeature && !this.extendedDpiFeature) {
        if (this.routed) continue;
        if (this.match.discovery)
          throw this.fail(
            'unsupported',
            '此 HID++ 端点未提供已实现版本的 DPI 功能，不能据回报率功能认定为鼠标。'
          );
        if (!this.rateFeature) throw this.fail('unsupported', '此固件未提供已实现版本的 DPI 或回报率功能。');
      }
      this.target = target;
      if (this.routed) {
        const extRate = await this.featureAt(0x8061),
          identity = await this.featureAt(0x0003),
          name = await this.featureAt(0x0005),
          profile = await this.featureAt(0x8100);
        const index = (reply: Uint8Array) => (reply[0] > 0 && reply[0] < 0xfe ? reply[0] : 0);
        this.extendedRateFeature = extRate[2] === 0 ? index(extRate) : 0;
        this.identityFeature = index(identity);
        this.nameFeature = index(name);
        this.profileFeature = index(profile);
      }
      const indexes = [
        this.dpiFeature,
        this.extendedDpiFeature,
        this.rateFeature,
        this.extendedRateFeature,
        this.identityFeature,
        this.nameFeature,
        this.profileFeature
      ].filter(Boolean);
      if (new Set(indexes).size !== indexes.length) throw this.fail('protocol', '设备返回了冲突的功能索引。');
      return protocol;
    }
    throw this.fail('device-not-ready', '没有配对槽位返回可用的 DPI 传感器。请唤醒鼠标后重连。');
  }

  private async verifyIdentity(): Promise<void> {
    if (!this.routed || !this.identityFeature) return;
    const identity = decodeHidppIdentity(await this.command(this.identityFeature, 0));
    if (this.identity && identity.key !== this.identity.key)
      throw this.fail('identity-changed', '接收器配对设备已改变，请重新连接后检查设置。');
    this.identity = identity;
  }

  private async deviceName(): Promise<string | undefined> {
    if (!this.nameFeature) return undefined;
    const length = (await this.command(this.nameFeature, 0))[0];
    if (!length) return undefined;
    const bytes = new Uint8Array(length);
    for (let offset = 0; offset < length;) {
      const chunk = await this.command(this.nameFeature, 0x10, [offset]),
        count = Math.min(chunk.length, length - offset);
      if (!count) throw this.fail('protocol', 'HID++ device name was incomplete.');
      bytes.set(chunk.slice(0, count), offset);
      offset += count;
    }
    return (
      new TextDecoder()
        .decode(bytes)
        .replace(/[\u0000-\u001f\u007f]/g, '')
        .trim() || undefined
    );
  }

  connect(): Promise<DeviceRuntimeState> {
    return this.enqueue(async () => {
      if (this.state) return this.readState();
      try {
        await this.open();
        const protocol = await this.selectTarget();
        await this.verifyIdentity();
        const reportedName = await this.deviceName();
        const model =
          reportedName ??
          (this.identity?.wirelessId ? HIDPP_PAIRED_MODELS[this.identity.wirelessId] : undefined) ??
          this.match.model;
        // Identity transport IDs distinguish a cable pass-through slot from RF.
        const connection =
          this.identity?.usbId === this.device.productId.toString(16).toUpperCase()
            ? 'wired'
            : this.receiver
              ? 'receiver'
              : this.match.connection;
        this.state = {
          adapterId: this.match.adapterId,
          model,
          connection,
          protocolVersion: `${protocol[0]}.${protocol[1]}`,
          hardwareVerified: false,
          writeMode: this.routed
            ? 'experimental-volatile'
            : this.match.discovery
              ? 'experimental-device'
              : 'experimental-volatile'
        };
        return await this.readState();
      } catch (error) {
        this.end(error);
        throw error;
      }
    });
  }

  private async readExtendedRanges(axis: 0 | 1): Promise<DpiLimits> {
    const decoder = new ExtendedDpiRangeDecoder(axis);
    for (let page = 0; page < HIDPP_EXTENDED_MAX_PAGES; page++) {
      const limits = decoder.add(await this.command(this.extendedDpiFeature, 0x20, [0, axis, page]), page);
      if (limits) return limits;
    }
    throw this.fail('protocol', 'Unterminated extended DPI ranges.');
  }

  private async readExtendedDpi(): Promise<ExtendedDpiSnapshot> {
    const count = (await this.command(this.extendedDpiFeature, 0))[0];
    if (!count) throw this.fail('unsupported', '设备未报告可读取的 DPI 传感器。');
    const capabilities = decodeExtendedCapabilities(await this.command(this.extendedDpiFeature, 0x10, [0]));
    const x = await this.readExtendedRanges(0);
    const y = capabilities.independentY ? await this.readExtendedRanges(1) : undefined;
    const issues: string[] = [];
    if (capabilities.unknownFlags)
      issues.push(
        `扩展 DPI 能力位 0x${capabilities.unknownFlags.toString(16).padStart(2, '0')} 未收录，本次只读不写。`
      );
    // An unreadable LOD list stays local to LOD: the vendor's own Fn4 is the only
    // count-dependent reply, and no other field's offset depends on it.
    let lodOptions: number[] = [];
    if (capabilities.lod) {
      try {
        lodOptions = decodeExtendedLodOptions(
          await this.command(this.extendedDpiFeature, 0x40, [0]),
          capabilities.lodCount
        );
      } catch (error) {
        if (!isExtendedDpiDegradable(error)) throw error;
        issues.push(
          `抬升高度选项未能解码（${error instanceof Error ? error.message : String(error)}），本次只读不写。`
        );
      }
    }
    const parameters = decodeExtendedParameters(await this.command(this.extendedDpiFeature, 0x50, [0]));
    const snapshot = {
      count,
      capabilities,
      x,
      y,
      lodOptions,
      parameters,
      ...(issues.length ? { issues } : {})
    };
    validateExtendedParameters(snapshot);
    return snapshot;
  }

  private async readProfileTarget(): Promise<{ mode: number; activeProfile?: number } | undefined> {
    if (!this.profileFeature) return undefined;
    const mode = (await this.command(this.profileFeature, 0x20))[0];
    if (mode !== 1 && mode !== 2) throw this.fail('protocol', '设备返回了未知的板载配置模式。');
    if (mode === 2) return { mode };
    const active = await this.command(this.profileFeature, 0x40);
    return { mode, activeProfile: (active[0] << 8) | active[1] };
  }

  private async readState(publish = true): Promise<DeviceRuntimeState> {
    this.check();
    if (!this.state) throw this.fail('not-connected', '请先连接设备。');
    try {
      await this.verifyIdentity();
      const next: DeviceRuntimeState = { ...this.state };
      const profile = await this.readProfileTarget();
      const activeProfile = profile?.activeProfile;
      this.profileMode = profile?.mode;
      if (this.routed)
        next.settingsTarget = `hidpp:${this.target}:${this.identity?.key ?? 'sensor'}:${this.profileMode ?? 0}:${activeProfile ?? 0}`;
      if (this.extendedDpiFeature) {
        const snapshot = await this.readExtendedDpi();
        this.extendedDpi = snapshot;
        const { parameters: p, x, y, lodOptions } = snapshot;
        // Keep observed zero values visible without substituting the defaults.
        next.telemetry = { ...next.telemetry, dpiX: p.x, dpiY: p.y };
        delete next.dpi;
        delete next.liftOffDistance;
        delete next.settingGroups;
        if (extendedDpiWritable(snapshot)) {
          next.dpi = { ...x, current: p.x, default: p.defaultX, axes: 'x' };
          if (y)
            next.settingGroups = [
              {
                id: 'hidpp-2202-dpi',
                label: { zh: '传感器 1 独立 DPI', en: 'Sensor 1 independent DPI' },
                section: 'performance',
                description: {
                  zh: 'X 与 Y 分别设置，一起应用；上方 DPI 控件只改变 X。',
                  en: 'Set X and Y independently and apply together. The DPI control above changes X only.'
                },
                fields: [
                  {
                    key: 'x',
                    label: { zh: 'X 轴 DPI', en: 'X-axis DPI' },
                    kind: 'number',
                    current: p.x,
                    min: x.min,
                    max: x.max,
                    step: x.step,
                    options: x.values
                  },
                  {
                    key: 'y',
                    label: { zh: 'Y 轴 DPI', en: 'Y-axis DPI' },
                    kind: 'number',
                    current: p.y,
                    min: y.min,
                    max: y.max,
                    step: y.step,
                    options: y.values
                  }
                ]
              }
            ];
          const labeledOptions = lodOptions.filter(value => value >= 1 && value <= 3);
          if (snapshot.capabilities.lod && labeledOptions.length)
            next.liftOffDistance = {
              current: p.lod,
              options: labeledOptions,
              levels: { 1: 'low', 2: 'medium', 3: 'high' }
            };
        }
      } else if (this.dpiFeature) {
        const count = await this.command(this.dpiFeature, 0);
        if (count[0] !== 1) throw this.fail('unsupported', '当前适配器只允许已确认的单传感器设备。');
        const limits = decodeDpiLimits(await this.command(this.dpiFeature, 0x10, [0]));
        next.dpi = decodeDpi(await this.command(this.dpiFeature, 0x20, [0]), limits);
      }
      delete next.pollingRate;
      next.featureIssues = next.featureIssues?.filter(issue => issue.feature !== 'polling-rate');
      if (!next.featureIssues?.length) delete next.featureIssues;
      try {
        // Isolate correlated GET errors; transport faults remain terminal.
        if (this.extendedRateFeature) {
          const options = decodeHidppExtendedRates(
            await this.command(this.extendedRateFeature, 0x10, [], { optionalReply: true })
          );
          const current = decodeHidppExtendedRate(
            await this.command(this.extendedRateFeature, 0x20, [], { optionalReply: true }),
            options
          );
          next.pollingRate = { current, options };
        } else if (this.rateFeature) {
          const options = decodePollingOptions(
            (await this.command(this.rateFeature, 0, [], { optionalReply: true }))[0]
          );
          next.pollingRate = {
            current: decodePollingRate(
              (await this.command(this.rateFeature, 0x10, [], { optionalReply: true }))[0],
              options
            ),
            options
          };
        }
      } catch (error) {
        if (!(error instanceof HidppProbeFailure)) throw error;
        (next.featureIssues ??= []).push({ feature: 'polling-rate', message: error.message });
      }
      if (this.profileFeature) {
        next.settingGroups = [
          ...(next.settingGroups ?? []).filter(group => group.id !== 'hidpp-profile-mode'),
          {
            id: 'hidpp-profile-mode',
            label: { zh: '配置来源', en: 'Configuration source' },
            section: 'performance',
            description:
              this.target !== 0xff
                ? {
                    zh: '修改实时 DPI 或回报率会切到软件控制。板载配置保留，切回板载即可恢复；实时设置不保证断电后保留。',
                    en: 'Live DPI or polling edits switch to software control. Saved onboard profiles remain available by switching back; live settings may reset after power loss.'
                  }
                : {
                    zh: '板载模式使用鼠标保存的配置；软件模式使用实时设置。切换会重新读取当前配置。',
                    en: 'Onboard mode uses saved profiles; software mode uses live settings. Switching reloads the current configuration.'
                  },
            fields: [
              {
                key: 'mode',
                label: { zh: '模式', en: 'Mode' },
                kind: 'number',
                current: this.profileMode!,
                options: [1, 2],
                optionLabels: {
                  1: { zh: '板载配置', en: 'Onboard profiles' },
                  2: { zh: '软件控制', en: 'Software control' }
                }
              }
            ]
          }
        ];
        next.telemetry = { ...next.telemetry, activeProfile };
      }
      const profileAfter = await this.readProfileTarget();
      if (profileAfter?.mode !== profile?.mode || profileAfter?.activeProfile !== profile?.activeProfile)
        throw this.fail(
          'changed-during-read',
          '设备配置来源或板载配置在读取期间改变，请重新连接后检查设置。'
        );
      await this.verifyIdentity();
      return publish ? this.publish(next) : next;
    } catch (error) {
      this.end(error);
      throw error;
    }
  }

  read(): Promise<DeviceRuntimeState> {
    return this.enqueue(() => this.readState());
  }

  private async ensureHostControl(): Promise<boolean> {
    await this.verifyIdentity();
    if (this.target === 0xff || !this.profileFeature || this.profileMode === 2) return false;
    await this.sending(() => this.command(this.profileFeature, 0x10, [2]));
    const mode = await this.verifying(() => this.command(this.profileFeature, 0x20));
    if (mode[0] !== 2) throw this.fail('readback-mismatch', '鼠标未切换到软件控制，设置未继续写入。');
    this.profileMode = 2;
    return true;
  }

  setDpi(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'dpi' }, consent, () => async () => {
      const baseline = await this.readState();
      if (this.extendedDpiFeature) return this.writeExtendedDpi({ x: value }, baseline);
      if (!baseline.dpi || !this.dpiFeature || !validDpi(value, baseline.dpi))
        throw this.fail('invalid-value', 'DPI 超出设备实际报告的范围或步进。', { setting: 'dpi' });
      if (baseline.dpi.current === value) return baseline;
      try {
        if (await this.ensureHostControl()) {
          const live = await this.readState(false);
          if (!live.dpi || !validDpi(value, live.dpi))
            throw this.fail('invalid-value', '软件模式的 DPI 范围不接受此值。', { setting: 'dpi' });
          if (live.dpi.current === value) return this.publish(live);
        }
        const response = await this.sending(() =>
          this.command(this.dpiFeature, 0x30, [0, value >> 8, value & 0xff])
        );
        const echoed = (response[1] << 8) | response[2];
        if (response[0] !== 0 || (echoed !== 0 && echoed !== value))
          throw this.fail('write-unconfirmed', 'DPI 写入确认值不匹配。', { setting: 'dpi' });
        const after = await this.verifying(() => this.readState(false));
        if (after.dpi?.current !== value)
          throw this.fail('readback-mismatch', 'DPI 回读与目标值不一致。写入可能已部分生效，请重连检查。', {
            setting: 'dpi',
            expected: value,
            observed: after.dpi?.current
          });
        return this.publish(after);
      } catch (error) {
        this.end(error);
        throw error;
      }
    });
  }

  private async writeExtendedDpi(
    values: Partial<Pick<ExtendedDpiParameters, 'x' | 'y' | 'lod'>>,
    baseline: DeviceRuntimeState
  ): Promise<DeviceRuntimeState> {
    const before = this.extendedDpi;
    if (!before || !extendedDpiWritable(before))
      throw this.fail(
        'unsupported',
        '当前原始 DPI 或 LOD 为零，整组写入语义尚未确认，请先在厂商驱动中设置非零值。',
        { setting: 'dpi' }
      );
    const target = { ...before.parameters, ...values };
    if (
      !validDpi(target.x, before.x) ||
      (before.capabilities.independentY && (!before.y || !validDpi(target.y, before.y))) ||
      (values.y !== undefined && !before.capabilities.independentY)
    )
      throw this.fail('invalid-value', 'DPI 超出对应轴实际报告的范围或步进。', { setting: 'dpi' });
    if (
      values.lod !== undefined &&
      (!before.capabilities.lod || values.lod < 1 || !before.lodOptions.includes(values.lod))
    )
      throw this.fail('invalid-value', 'LOD 不在设备实际报告的选项中。', { setting: 'liftOffDistance' });
    if (
      target.x === before.parameters.x &&
      target.y === before.parameters.y &&
      target.lod === before.parameters.lod
    )
      return baseline;
    try {
      if (await this.ensureHostControl()) return this.writeExtendedDpi(values, await this.readState(false));
      const parameters = encodeExtendedParameters(target, before.capabilities);
      const response = await this.sending(() => this.command(this.extendedDpiFeature, 0x60, parameters));
      if (response.length < 1 || response[0] !== 0)
        throw this.fail('write-unconfirmed', '扩展 DPI 写入确认的传感器不匹配。');
      // A separate Fn5 read is part of this readState; the ACK is not readback.
      const after = await this.verifying(() => this.readState(false));
      const observed = this.extendedDpi!;
      const p = observed.parameters;
      const sameLimits = (a: DpiLimits | undefined, b: DpiLimits | undefined) =>
        a === undefined || b === undefined
          ? a === b
          : a.min === b.min &&
            a.max === b.max &&
            a.step === b.step &&
            a.values?.join(',') === b.values?.join(',');
      // Native forces unsupported fields to zero but does not establish whether
      // their GET bytes retain old data or become zero. Only supported current
      // fields have value semantics; defaults and advertised limits stay checked.
      if (
        observed.count !== before.count ||
        observed.capabilities.flags !== before.capabilities.flags ||
        observed.capabilities.lodCount !== before.capabilities.lodCount ||
        observed.lodOptions.join(',') !== before.lodOptions.join(',') ||
        !sameLimits(observed.x, before.x) ||
        !sameLimits(observed.y, before.y) ||
        p.x !== target.x ||
        (before.capabilities.independentY && p.y !== target.y) ||
        (before.capabilities.lod && p.lod !== target.lod) ||
        p.defaultX !== before.parameters.defaultX ||
        p.defaultY !== before.parameters.defaultY
      )
        throw this.fail(
          'readback-mismatch',
          '扩展 DPI 整组回读与目标值或保留参数不一致。写入可能已部分生效，请重连检查。'
        );
      return this.publish(after);
    } catch (error) {
      this.end(error);
      throw error;
    }
  }

  setSettingGroup(
    id: string,
    values: Record<string, number>,
    consent: { confirm: true }
  ): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'settingGroup', item: id }, consent, () => {
      const draft = { ...values };
      return async () => {
        if (id === 'hidpp-profile-mode') {
          if (
            !this.profileFeature ||
            Object.keys(draft).length !== 1 ||
            !Object.hasOwn(draft, 'mode') ||
            ![1, 2].includes(draft.mode)
          )
            throw this.fail('invalid-value', '无效的 Logitech 配置模式。', { setting: 'settingGroup' });
          const baseline = await this.readState();
          if (this.profileMode === draft.mode) return baseline;
          try {
            await this.verifyIdentity();
            await this.sending(() => this.command(this.profileFeature, 0x10, [draft.mode]));
            const after = await this.verifying(() => this.readState(false));
            if (this.profileMode !== draft.mode)
              throw this.fail('readback-mismatch', 'Logitech 配置模式回读不匹配。', {
                setting: 'settingGroup'
              });
            return this.publish(after);
          } catch (error) {
            this.end(error);
            throw error;
          }
        }
        if (
          id !== 'hidpp-2202-dpi' ||
          !this.extendedDpiFeature ||
          Object.keys(draft).length !== 2 ||
          !Object.hasOwn(draft, 'x') ||
          !Object.hasOwn(draft, 'y')
        )
          throw this.fail('invalid-value', '未知或不完整的 DPI 设置组。', { setting: 'settingGroup' });
        const baseline = await this.readState();
        return this.writeExtendedDpi(draft, baseline);
      };
    });
  }

  setLiftOffDistance(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'liftOffDistance' }, consent, () => async () => {
      if (!this.extendedDpiFeature)
        throw this.fail('unavailable', '此设备未提供可写的扩展 LOD 功能。', { setting: 'liftOffDistance' });
      const baseline = await this.readState();
      return this.writeExtendedDpi({ lod: value }, baseline);
    });
  }

  setPollingRate(value: number, consent: { confirm: true }): Promise<DeviceRuntimeState> {
    return this.writeSetting({ setting: 'pollingRate' }, consent, () => async () => {
      const baseline = await this.readState();
      if (
        !baseline.pollingRate ||
        (!this.rateFeature && !this.extendedRateFeature) ||
        !Number.isInteger(value) ||
        !baseline.pollingRate.options.includes(value)
      )
        throw this.fail('invalid-value', '回报率不在设备实际报告的选项中。', { setting: 'pollingRate' });
      if (baseline.pollingRate.current === value) return baseline;
      try {
        if (await this.ensureHostControl()) {
          const live = await this.readState(false);
          if (!live.pollingRate?.options.includes(value))
            throw this.fail('invalid-value', '软件模式的回报率选项不接受此值。', { setting: 'pollingRate' });
          if (live.pollingRate.current === value) return this.publish(live);
        }
        if (this.extendedRateFeature)
          await this.sending(() =>
            this.command(this.extendedRateFeature, 0x30, [HIDPP_EXTENDED_RATES.indexOf(value)])
          );
        else await this.sending(() => this.command(this.rateFeature, 0x20, [1000 / value]));
        const after = await this.verifying(() => this.readState(false));
        if (after.pollingRate?.current !== value)
          throw this.fail('readback-mismatch', '回报率回读与目标值不一致。写入可能已部分生效，请重连检查。', {
            setting: 'pollingRate',
            expected: value,
            observed: after.pollingRate?.current
          });
        return this.publish(after);
      } catch (error) {
        this.end(error);
        throw error;
      }
    });
  }
}

export function createMouseSession(device: HidDevice, options: MouseSessionOptions = {}): MouseSession {
  const match = matchRuntimeAdapter(device);
  if (!match) throw new DeviceError('unsupported', '设备未匹配经过范围限制的适配器，仅允许提交描述信息。');
  const transport = requireTransport(device, ['output', 'input']);
  if (!transport) throw new DeviceError('unsupported', '浏览器未提供完整的 WebHID 传输接口。');
  return new HidppSession(transport, match, options);
}
